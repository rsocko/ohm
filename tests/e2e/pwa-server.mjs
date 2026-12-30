import { createServer } from 'node:http';
import { handler } from '../../build/handler.js';

createServer((req, res) => {
	const url = new URL(req.url, 'http://127.0.0.1:5182');
	if (url.pathname === '/__pwa_ready') {
		res.end('ready');
	} else if (url.pathname === '/api/nocodb' && url.searchParams.get('table') === '__pwa_smoke') {
		res.setHeader('content-type', 'application/json');
		res.end('{"records":[]}');
	} else if (url.pathname === '/api/image' && url.searchParams.get('path') === '__pwa_smoke') {
		res.setHeader('content-type', 'image/svg+xml');
		res.end('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
	} else if (url.pathname.startsWith('/api/')) {
		res.setHeader('content-type', 'application/json');
		res.end('{}');
	} else {
		handler(req, res);
	}
}).listen(5182, '127.0.0.1');
