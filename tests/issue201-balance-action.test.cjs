'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
// Default upstream suite has no npm dependencies. Opt in to the real parser locally.
const registerParser = process.env.JK_TEST_REAL_PARSER === '1'
    ? require('node-red-contrib-buffer-parser/buffer-parser.js') : null;

const root = path.resolve(__dirname, '..');
const original = process.env.JK_TEST_FLOW_PATH || path.join(root, 'rootfs/etc/node-red/flows.json');
const byId = new Map(JSON.parse(fs.readFileSync(original, 'utf8')).map(node => [node.id, node]));

// Check the actual checked-in parser declaration and exercise production Function nodes.
// If explicitly enabled, decode with the real buffer-parser plugin as well.
function decode(parserId, raw) {
    const spec = byId.get(parserId);
    const items = spec.items.filter(item => item.name === 'Balance_Action_B');
    assert.equal(items.length, 1);
    assert.deepEqual({ type: items[0].type, offset: items[0].offset,
        length: items[0].length, scale: items[0].scale },
        { type: 'byte', offset: 172, length: 1, scale: '1' });
    if (!registerParser) return { Balance_Action_B: raw, Balance_courant_A: -1.25,
        Switch_Charge_B: 1, Switch_Balance_B: 0 };
    let Parser;
    let input;
    let output;
    registerParser({
        nodes: {
            registerType(name, constructor) {
                assert.equal(name, 'buffer-parser');
                Parser = constructor;
            },
            createNode(node) {
                node.on = (event, handler) => {
                    assert.equal(event, 'input');
                    input = handler;
                };
                node.status = () => {};
                node.error = error => { throw new Error(String(error)); };
                node.send = msg => { output = msg; };
            },
        },
        util: {
            evaluateNodeProperty(value, type, node, msg, callback) {
                callback(null, type === 'msg' ? msg[value] : value);
            },
        },
    });
    new Parser(structuredClone(byId.get(parserId)));
    const frame = Buffer.alloc(300);
    frame.writeInt16LE(-1250, 170);
    frame.writeUInt8(raw, 172);
    frame.writeUInt8(1, 198);
    frame.writeUInt8(0, 200);
    input({ payload: frame });
    assert.ok(output, 'decoder did not emit a payload');
    return output.payload;
}

function execute(id, msg, context = new Map()) {
    return vm.runInNewContext('(function () {\n' + byId.get(id).func + '\n})()', {
        msg,
        flow: { get: key => context.get(key), set: (key, value) => context.set(key, value) },
        global: { get: key => key === 'slaveAddress-Trame3' ? 1 :
            key === 'bms_broadcasting' ? id === '39f7fd7720e246a1' : undefined },
        node: { warn() {}, debug() {}, status() {} },
    }, { timeout: 1000 });
}
const paths = [
    { name: 'active polling', parser: 'c437bd1d4debf783',
      publisher: '653aafd0b7ddd759', address: 1 },
    { name: 'broadcast', parser: 'e1e32d6c66126190',
      publisher: '39f7fd7720e246a1', address: 2 },
    { name: 'broadcast master', parser: 'e1e32d6c66126190',
      publisher: '39f7fd7720e246a1', address: 0 },
];

for (const p of paths) {
    for (const raw of [0, 1, 2]) {
        test(`${p.name}: BalanSta ${raw} -> ${raw === 0 ? 'OFF' : 'ON'}`, () => {
            const decoded = decode(p.parser, raw);
            assert.equal(decoded.Balance_Action_B, raw, 'preserve enum');
            assert.equal(decoded.Balance_courant_A, -1.25);
            const context = new Map();
            const run = () => execute(p.publisher,
                { payload: { ...decoded }, bms_numero: p.address, _issue16611_reply_bms: p.address }, context)[0];
            const address = p.address === 0 ? 'master' : p.address;
            const base = `BMS_${address}`;
            const entity = `bms_${address}_bms_Balance_Action`;
            const cold = run();
            const state = cold.filter(m => m.topic === base + '/Balance_Action');
            assert.equal(state.length, 1);
            assert.equal(state[0].payload, raw === 0 ? 0 : 1);
            const discovery = cold.find(m =>
                m.topic === `homeassistant/binary_sensor/${entity}/config`);
            assert.ok(discovery, 'original binary discovery topic disappeared');
            assert.equal(discovery.retain, true);
            const config = JSON.parse(discovery.payload);
            assert.equal(config.unique_id, base + '_device_bms_Balance_Action_v4');
            assert.equal(config.object_id, entity);
            assert.equal(config.default_entity_id, 'binary_sensor.' + entity);
            assert.equal(config.state_topic, base + '/Balance_Action');
            assert.equal(config.payload_on, '1');
            assert.equal(config.payload_off, '0');
            assert.equal(cold.find(m => m.topic === base + '/Switch_Charge').payload, 1);
            assert.equal(cold.find(m => m.topic === base + '/Switch_Balance').payload, 0);
            assert.equal(cold.find(m => m.topic === base + '/Balance_courant').payload, -1.25);
            assert(!cold.some(m => m.topic.includes('Balance_Phase')));
            // Existing HA deployments already have discovery; state still updates.
            const warm = run();
            assert.equal(warm.find(m => m.topic === base + '/Balance_Action').payload,
                raw === 0 ? 0 : 1);
            assert(!warm.some(m => m.topic === discovery.topic));
            if (p.name === 'active polling') {
                const dashboard = execute('5b3a149fadaaeeaf', { payload: { ...decoded } });
                assert.equal(dashboard.payload.balance.action, raw !== 0);
                assert.equal(dashboard.payload.balance.courant, -1.25);
            }
        });
    }
    test(`${p.name}: unsupported state is never coerced to ON; missing field stays missing`, () => {
        for (const raw of [3, 255]) {
            const decoded = decode(p.parser, raw);
            const messages = execute(p.publisher,
                { payload: decoded, bms_numero: p.address, _issue16611_reply_bms: p.address })[0];
            assert.equal(messages.find(m => m.topic === `BMS_${p.address === 0 ? 'master' : p.address}/Balance_Action`).payload, raw);
        }
        const messages = execute(p.publisher,
            { payload: { Switch_Balance_B: 1 }, bms_numero: p.address, _issue16611_reply_bms: p.address })[0];
        assert(!messages.some(m => m.topic === `BMS_${p.address === 0 ? 'master' : p.address}/Balance_Action`));
    });
}
test('active polling still refuses unverified or conflicting BMS identity', () => {
    const payload = decode(paths[0].parser, 2);
    assert.equal(execute(paths[0].publisher, { payload, bms_numero: 1 }), null);
    assert.equal(execute(paths[0].publisher, { payload, bms_numero: 1,
        _issue16611_reply_bms: 2 }), null);
});

// Verify a warm installation transitions both ways, without rediscovery or cross-BMS topics.
for (const p of paths) {
    test(`${p.name}: state transitions 0 -> 1 -> 2 -> 0 without rediscovery`, () => {
        const ctx = new Map();
        const address = p.address === 0 ? 'master' : p.address;
        const topic = `BMS_${address}/Balance_Action`;
        let first = true;
        for (const raw of [0, 1, 2, 0]) {
            const payload = decode(p.parser, raw);
            const output = execute(p.publisher, { payload, bms_numero: p.address,
                _issue16611_reply_bms: p.address }, ctx)[0];
            assert.equal(output.filter(m => m.topic === topic).length, 1);
            assert.equal(output.find(m => m.topic === topic).payload, raw === 0 ? 0 : 1);
            assert(!output.some(m => /^BMS_.*\/Balance_Action$/.test(m.topic) && m.topic !== topic));
            if (!first) assert(!output.some(m => m.topic === `homeassistant/binary_sensor/bms_${address}_bms_Balance_Action/config`));
            first = false;
        }
    });
}
