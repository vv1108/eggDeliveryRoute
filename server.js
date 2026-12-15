'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { EXACT_STOP_LIMIT, optimizeRoute } = require('./route-optimizer');

const PORT = Number(process.env.PORT || 8080);
const HOST = '127.0.0.1';
const PAGE_PATH = path.join(__dirname, 'egg_delivery_route_v3.html');
const WAYPOINTS_URL = 'https://apis-navi.kakaomobility.com/v1/waypoints/directions';
const ORIGINS_URL = 'https://apis-navi.kakaomobility.com/v1/origins/directions';
const MAX_STOPS = 30;
const MAX_BODY_BYTES = 64 * 1024;

function sendJson(response, status, value) {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    response.end(JSON.stringify(value));
}

function readJson(request) {
    return new Promise((resolve, reject) => {
        let body = '';
        request.setEncoding('utf8');
        request.on('data', chunk => {
            body += chunk;
            if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
                reject(Object.assign(new Error('요청 데이터가 너무 큽니다.'), { status: 413 }));
                request.destroy();
            }
        });
        request.on('end', () => {
            try {
                resolve(JSON.parse(body));
            } catch {
                reject(Object.assign(new Error('요청 JSON 형식이 올바르지 않습니다.'), { status: 400 }));
            }
        });
        request.on('error', reject);
    });
}

function validatePoint(point, label) {
    if (!point || typeof point !== 'object'
        || typeof point.x !== 'number' || !Number.isFinite(point.x)
        || typeof point.y !== 'number' || !Number.isFinite(point.y)
        || point.x < -180 || point.x > 180
        || point.y < -90 || point.y > 90) {
        throw Object.assign(new Error(`${label} 좌표를 확인할 수 없습니다.`), { status: 400 });
    }
    return { x: point.x, y: point.y };
}

function validateRequest(value) {
    if (!value || !Array.isArray(value.stops)
        || value.stops.length < 1 || value.stops.length > MAX_STOPS) {
        throw Object.assign(
            new Error(`배송지는 1곳 이상 ${MAX_STOPS}곳 이하로 입력해 주세요.`),
            { status: 400 }
        );
    }
    const depot = validatePoint(value.depot, '출발지');
    const stops = value.stops.map((stop, index) => {
        if (!stop || typeof stop.name !== 'string' || typeof stop.address !== 'string'
            || !stop.name.trim() || !stop.address.trim()) {
            throw Object.assign(new Error(`${index + 1}번째 배송지 이름과 주소를 확인해 주세요.`), {
                status: 400
            });
        }
        return {
            name: stop.name.trim().slice(0, 120),
            address: stop.address.trim().slice(0, 300),
            ...validatePoint(stop, `${index + 1}번째 배송지`)
        };
    });
    return { depot, stops };
}

async function callKakao(url, body, apiKey) {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `KakaoAK ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
    });
    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error(`카카오모빌리티 API가 JSON이 아닌 응답을 반환했습니다 (HTTP ${response.status}).`);
    }
    if (!response.ok) {
        const detail = payload.msg || payload.message || payload.error || `HTTP ${response.status}`;
        throw new Error(`카카오모빌리티 API 요청 실패: ${detail}`);
    }
    return payload;
}

function haversineMeters(left, right) {
    const radians = degrees => degrees * Math.PI / 180;
    const latitudeDelta = radians(right.y - left.y);
    const longitudeDelta = radians(right.x - left.x);
    const value = Math.sin(latitudeDelta / 2) ** 2
        + Math.cos(radians(left.y)) * Math.cos(radians(right.y))
        * Math.sin(longitudeDelta / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

async function getRoadDistanceMatrix(points, apiKey) {
    const matrix = points.map((_, row) =>
        points.map((__, column) => row === column ? 0 : Infinity));

    for (let destinationIndex = 0; destinationIndex < points.length; destinationIndex++) {
        const destination = points[destinationIndex];
        const origins = points
            .map((point, index) => ({ point, index }))
            .filter(({ point, index }) => index !== destinationIndex
                && haversineMeters(point, destination) >= 5);

        for (const { index } of points
            .map((point, index) => ({ point, index }))
            .filter(({ point, index }) => index !== destinationIndex
                && haversineMeters(point, destination) < 5)) {
            matrix[index][destinationIndex] = 0;
        }
        if (!origins.length) continue;

        const result = await callKakao(ORIGINS_URL, {
            origins: origins.map(({ point, index }) => ({
                x: point.x,
                y: point.y,
                key: String(index)
            })),
            destination: { x: destination.x, y: destination.y },
            radius: 10000,
            priority: 'DISTANCE'
        }, apiKey);

        if (!Array.isArray(result.routes)) {
            throw new Error('카카오모빌리티 API 응답에 도로 경로 정보가 없습니다.');
        }
        for (const route of result.routes) {
            const originIndex = Number(route.key);
            const distance = Number(route.summary && route.summary.distance);
            if (route.result_code === 0 && Number.isInteger(originIndex)
                && Number.isFinite(distance) && distance >= 0) {
                matrix[originIndex][destinationIndex] = distance;
            }
        }
    }

    return matrix;
}

async function optimizeStops(depot, stops, apiKey) {
    const points = [depot, ...stops];
    const matrix = await getRoadDistanceMatrix(points, apiKey);
    const order = optimizeRoute(matrix);
    const orderedStops = order.map(index => stops[index - 1]);
    const finalRoute = await callKakao(WAYPOINTS_URL, {
        origin: { x: depot.x, y: depot.y, name: '도울마트' },
        destination: { x: depot.x, y: depot.y, name: '도울마트' },
        waypoints: orderedStops.map(stop => ({
            x: stop.x,
            y: stop.y,
            name: stop.name
        })),
        priority: 'DISTANCE',
        summary: true
    }, apiKey);
    const route = Array.isArray(finalRoute.routes) && finalRoute.routes[0];
    if (!route || route.result_code !== 0 || !route.summary) {
        const message = route && route.result_msg
            ? route.result_msg
            : '최종 배송 코스를 계산할 수 없습니다.';
        throw new Error(message);
    }

    return {
        order: order.map(index => index - 1),
        distance: route.summary.distance,
        duration: route.summary.duration,
        exactOrder: stops.length <= EXACT_STOP_LIMIT
    };
}

function createServer() {
    return http.createServer(async (request, response) => {
        if (request.method === 'GET' && request.url === '/api/health') {
            return sendJson(response, 200, { ok: true, apiKeyConfigured: Boolean(process.env.KAKAO_REST_API_KEY) });
        }
        if (request.method === 'GET' && (request.url === '/' || request.url === '/egg_delivery_route_v3.html')) {
            fs.readFile(PAGE_PATH, (error, content) => {
                if (error) return sendJson(response, 500, { error: '배송 코스 페이지를 읽지 못했습니다.' });
                response.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'no-store'
                });
                response.end(content);
            });
            return;
        }
        if (request.method !== 'POST' || request.url !== '/api/optimize') {
            return sendJson(response, 404, { error: '요청한 주소를 찾을 수 없습니다.' });
        }
        if (!process.env.KAKAO_REST_API_KEY) {
            return sendJson(response, 503, {
                error: '카카오모빌리티 REST API 키가 설정되지 않았습니다. PowerShell에서 KAKAO_REST_API_KEY 환경변수를 설정하고 서버를 다시 시작하세요.'
            });
        }

        try {
            const input = validateRequest(await readJson(request));
            const result = await optimizeStops(
                input.depot,
                input.stops,
                process.env.KAKAO_REST_API_KEY.trim()
            );
            sendJson(response, 200, result);
        } catch (error) {
            const status = error.status || 502;
            sendJson(response, status, { error: error.message || '배송 코스를 계산하지 못했습니다.' });
        }
    });
}

if (require.main === module) {
    if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
        console.error('PORT 환경변수는 1~65535 사이의 정수여야 합니다.');
        process.exitCode = 1;
    } else {
        createServer().listen(PORT, HOST, () => {
            console.log(`배송 코스 서버 실행: http://${HOST}:${PORT}`);
            if (!process.env.KAKAO_REST_API_KEY) {
                console.warn('KAKAO_REST_API_KEY가 설정되지 않아 도로 경로 계산은 사용할 수 없습니다.');
            }
        });
    }
}

module.exports = { createServer, getRoadDistanceMatrix, optimizeStops, validateRequest };
