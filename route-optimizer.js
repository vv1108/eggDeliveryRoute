'use strict';

const EXACT_STOP_LIMIT = 16;

function routeCost(matrix, order) {
    let total = 0;
    let current = 0;

    for (const stop of order) {
        total += matrix[current][stop];
        current = stop;
    }

    return total + matrix[current][0];
}

function exactRoute(matrix) {
    const stopCount = matrix.length - 1;
    const stateCount = 1 << stopCount;
    const costs = new Float64Array(stateCount * stopCount);
    costs.fill(Infinity);
    const parents = new Int8Array(stateCount * stopCount);
    parents.fill(-1);

    for (let stop = 0; stop < stopCount; stop++) {
        costs[(1 << stop) * stopCount + stop] = matrix[0][stop + 1];
    }

    for (let mask = 1; mask < stateCount; mask++) {
        for (let last = 0; last < stopCount; last++) {
            if (!(mask & (1 << last))) continue;
            const previousMask = mask ^ (1 << last);
            if (!previousMask) continue;

            const slot = mask * stopCount + last;
            for (let previous = 0; previous < stopCount; previous++) {
                if (!(previousMask & (1 << previous))) continue;
                const candidate = costs[previousMask * stopCount + previous]
                    + matrix[previous + 1][last + 1];
                if (candidate < costs[slot]) {
                    costs[slot] = candidate;
                    parents[slot] = previous;
                }
            }
        }
    }

    const fullMask = stateCount - 1;
    let bestLast = -1;
    let bestCost = Infinity;
    for (let last = 0; last < stopCount; last++) {
        const candidate = costs[fullMask * stopCount + last] + matrix[last + 1][0];
        if (candidate < bestCost) {
            bestCost = candidate;
            bestLast = last;
        }
    }
    if (bestLast < 0 || !Number.isFinite(bestCost)) {
        throw new Error('배송지를 모두 방문하고 출발지로 돌아오는 경로를 찾지 못했습니다.');
    }

    const reversed = [];
    let mask = fullMask;
    let last = bestLast;
    while (last >= 0) {
        reversed.push(last + 1);
        const previous = parents[mask * stopCount + last];
        mask ^= 1 << last;
        last = previous;
    }
    return reversed.reverse();
}

function heuristicRoute(matrix) {
    const stopCount = matrix.length - 1;
    let bestOrder = null;
    let bestCost = Infinity;

    for (let first = 1; first <= stopCount; first++) {
        const order = [first];
        const visited = new Set(order);

        while (order.length < stopCount) {
            const current = order[order.length - 1];
            let next = -1;
            let nextCost = Infinity;
            for (let candidate = 1; candidate <= stopCount; candidate++) {
                if (visited.has(candidate)) continue;
                if (matrix[current][candidate] < nextCost) {
                    next = candidate;
                    nextCost = matrix[current][candidate];
                }
            }
            if (next < 0 || !Number.isFinite(nextCost)) break;
            order.push(next);
            visited.add(next);
        }
        if (order.length !== stopCount) continue;

        let improved = true;
        while (improved) {
            improved = false;
            for (let start = 0; start < stopCount - 1; start++) {
                for (let end = start + 1; end < stopCount; end++) {
                    const candidate = order.slice();
                    candidate.splice(start, end - start + 1, ...candidate.slice(start, end + 1).reverse());
                    const candidateCost = routeCost(matrix, candidate);
                    if (candidateCost < routeCost(matrix, order)) {
                        order.splice(0, order.length, ...candidate);
                        improved = true;
                    }
                }
            }
        }

        const cost = routeCost(matrix, order);
        if (cost < bestCost) {
            bestCost = cost;
            bestOrder = order;
        }
    }

    if (!bestOrder || !Number.isFinite(bestCost)) {
        throw new Error('배송지를 모두 방문하고 출발지로 돌아오는 경로를 찾지 못했습니다.');
    }
    return bestOrder;
}

function optimizeRoute(matrix) {
    if (!Array.isArray(matrix) || matrix.length < 2) {
        throw new TypeError('거리 행렬에는 출발지와 배송지가 필요합니다.');
    }
    const size = matrix.length;
    if (matrix.some(row => !Array.isArray(row) || row.length !== size
        || row.some(distance => typeof distance !== 'number'
            || Number.isNaN(distance) || distance < 0))) {
        throw new TypeError('거리 행렬 형식이 올바르지 않습니다.');
    }

    return size - 1 <= EXACT_STOP_LIMIT
        ? exactRoute(matrix)
        : heuristicRoute(matrix);
}

module.exports = { EXACT_STOP_LIMIT, optimizeRoute };
