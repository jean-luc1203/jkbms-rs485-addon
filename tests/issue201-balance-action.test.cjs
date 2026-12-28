'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { test, after } = require('node:test');
const registerParser = require('node-red-contrib-buffer-parser/buffer-parser.js');

const root = path.resolve(__dirname, '..');
const original = path.join(root, 'rootfs/etc/node-red/flows.json');
const originalBytes = fs.readFileSync(original);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue201-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const target = path.join(dir, 'flows.json');
fs.copyFileSync(original, target);

// Exercise the same build order as the HA image. Redirect only the
// existing #192 script's fixed container path, as its own test does.
const issue192 = fs.readFileSync(path.join(root, 'issue192_patch.cjs'), 'utf8');
const redirected = issue192.replace("const path = '/etc/node-red/flows.json';",
    'const path = ' + JSON.stringify(target) + ';');
assert.notEqual(redirected, issue192);
const issue192Temp = path.join(dir, 'issue192_patch.cjs');
fs.writeFileSync(issue192Temp, redirected);
execFileSync(process.execPath, [issue192Temp]);
const before = JSON.parse(fs.readFileSync(target, 'utf8'));
execFileSync(process.execPath, [path.join(root, 'issue201_patch.cjs'), target]);
const afterPatch = JSON.parse(fs.readFileSync(target, 'utf8'));
const byId = new Map(afterPatch.map(node => [node.id, node]));

// Run the actual buffer-parser plugin with just its Node-RED host mocked.
// No ports, broker, network or physical BMS are involved.
function decode(parserId, raw) {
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
        global: { get: key => key === 'slaveAddress-Trame3' ? 1 : undefined },
        node: { warn() {}, debug() {}, status() {} },
    }, { timeout: 1000 });
}
const paths = [
    { name: 'active polling', parser: 'c437bd1d4debf783',
      publisher: '653aafd0b7ddd759', address: 1 },
    { name: 'broadcast', parser: 'e1e32d6c66126190',
      publisher: '39f7fd7720e246a1', address: 2 },
];

for (const p of paths) {
    for (const raw of [0, 1, 2]) {
        test(`${p.name}: BalanSta ${raw} -> ${raw === 0 ? 'OFF' : 'ON'}`, () => {
            const decoded = decode(p.parser, raw);
            assert.equal(decoded.Balance_Action_B, raw, 'preserve enum');
            assert.equal(decoded.Balance_courant_A, -1.25);
            const context = new Map();
            const run = () => execute(p.publisher,
                { payload: { ...decoded }, bms_numero: p.address }, context)[0];
            const base = `BMS_${p.address}`;
            const entity = `bms_${p.address}_bms_Balance_Action`;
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
                { payload: decoded, bms_numero: p.address })[0];
            assert.equal(messages.find(m => m.topic === `BMS_${p.address}/Balance_Action`).payload, raw);
        }
        const messages = execute(p.publisher,
            { payload: { Switch_Balance_B: 1 }, bms_numero: p.address })[0];
        assert(!messages.some(m => m.topic === `BMS_${p.address}/Balance_Action`));
    });
}
test('only the two parser fields and three consumers change; baseline stays pristine', () => {
    const changed = before.filter((node, i) =>
        JSON.stringify(node) !== JSON.stringify(afterPatch[i])).map(node => node.id).sort();
    assert.deepEqual(changed, paths.flatMap(p => [p.parser, p.publisher])
        .concat('5b3a149fadaaeeaf').sort());
    assert.equal(before.length, afterPatch.length);
    assert.deepEqual(fs.readFileSync(original), originalBytes);
    for (let i = 0; i < before.length; i++) {
        const a = before[i], b = afterPatch[i];
        if (paths.some(p => p.parser === a.id)) {
            const copy = structuredClone(a);
            copy.items.find(item => item.name === 'Balance_Action_B').scale = '1';
            assert.deepEqual(b, copy);
        } else if (changed.includes(a.id)) {
            assert.deepEqual({ ...b, func: a.func }, a);
        }
    }
});
test('changed parser layout fails before writing the generated flow', () => {
    const corrupted = structuredClone(before);
    corrupted.find(n => n.id === paths[1].parser).items
        .find(item => item.name === 'Balance_Action_B').offset++;
    const badTarget = path.join(dir, 'bad.json');
    const badBytes = JSON.stringify(corrupted);
    fs.writeFileSync(badTarget, badBytes);
    assert.throws(() => execFileSync(process.execPath,
        [path.join(root, 'issue201_patch.cjs'), badTarget], { stdio: 'pipe' }),
        /unexpected BalanSta field/);
    assert.equal(fs.readFileSync(badTarget, 'utf8'), badBytes);
});
