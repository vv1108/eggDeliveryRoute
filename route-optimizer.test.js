'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { optimizeRoute } = require('./route-optimizer');

test('finds the shortest closed route using asymmetric road distances', () => {
    const distances = [
        [0, 3, 1],
        [1, 0, 1],
        [10, 1, 0]
    ];

    assert.deepEqual(optimizeRoute(distances), [2, 1]);
});

test('uses a bounded heuristic for a larger delivery list', () => {
    const size = 18;
    const distances = Array.from({ length: size }, (_, from) =>
        Array.from({ length: size }, (_, to) => from === to ? 0 : 1));

    const order = optimizeRoute(distances);
    assert.equal(order.length, size - 1);
    assert.equal(new Set(order).size, size - 1);
    assert.equal(order.includes(0), false);
});

test('rejects malformed distance matrices', () => {
    assert.throws(() => optimizeRoute([[0, 1], [1]]), /거리 행렬/);
});
