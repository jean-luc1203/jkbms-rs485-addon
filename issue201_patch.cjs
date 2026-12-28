'use strict';

const fs = require('node:fs');

// Keep the historical flow checked in unchanged; patch the bundled Legacy flow.
const flowPath = process.argv[2] || '/etc/node-red/flows.json';
const flows = JSON.parse(fs.readFileSync(flowPath, 'utf8'));

function nodeById(id, type) {
    const matches = flows.filter(node => node.id === id && node.type === type);
    if (matches.length !== 1) throw new Error('Issue #201: unexpected node ' + id);
    return matches[0];
}

function replaceOnce(node, from, to) {
    if (typeof node.func !== 'string' || node.func.split(from).length !== 2) {
        throw new Error('Issue #201: function anchor changed for ' + node.id);
    }
    node.func = node.func.replace(from, to);
}

// BalanSta is an unsigned enum, not a physical quantity.
for (const id of ['c437bd1d4debf783', 'e1e32d6c66126190']) {
    const parser = nodeById(id, 'buffer-parser');
    const items = parser.items.filter(item => item.name === 'Balance_Action_B');
    if (items.length !== 1 || items[0].type !== 'byte' ||
        items[0].offset !== 172 || items[0].length !== 1 ||
        items[0].scale !== '/100') {
        throw new Error('Issue #201: unexpected BalanSta field in ' + id);
    }
    items[0].scale = '1';
}

// Preserve the raw enum on the shared payload and normalize only the
// existing binary MQTT state. Unknown values never become ON.
const publish =
    'var publishedValue = key === "Balance_Action_B" && ' +
    '(payload[key] === 1 || payload[key] === 2) ? 1 : payload[key];\n' +
    '    topics[sensorTopic] = publishedValue;';
const active = nodeById('653aafd0b7ddd759', 'function');
replaceOnce(active,
    'topics[sensorTopic] = payload[key];\n    dynamicData[cleanKey] = payload[key];',
    publish + '\n    dynamicData[cleanKey] = publishedValue;');
const broadcast = nodeById('39f7fd7720e246a1', 'function');
replaceOnce(broadcast, 'topics[sensorTopic] = payload[key];', publish);

const dashboard = nodeById('5b3a149fadaaeeaf', 'function');
replaceOnce(dashboard, 'action: msg.payload.Balance_Action_B === 1,',
    'action: msg.payload.Balance_Action_B === 1 || msg.payload.Balance_Action_B === 2,');

// All anchors are validated before writing the generated flow.
fs.writeFileSync(flowPath, JSON.stringify(flows, null, 2) + '\n');
console.log('Issue #201: BalanSta decoding and binary state mapping corrected');
