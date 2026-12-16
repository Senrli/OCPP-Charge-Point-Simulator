import https from 'node:https';

const PROXY_PATH = '/ocpp-proxy';

const sendError = (socket, status, message) => {
  if (socket.destroyed) return;
  socket.end(`HTTP/1.1 ${status} ${message}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
};

const responseHead = (response) => {
  let head = `HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\n`;
  for (let i = 0; i < response.rawHeaders.length; i += 2) {
    head += `${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}\r\n`;
  }
  return `${head}\r\n`;
};

const handleUpgrade = (request, browserSocket, browserHead) => {
  let localUrl;
  try {
    localUrl = new URL(request.url, `http://${request.headers.host}`);
  } catch {
    return;
  }
  if (localUrl.pathname !== PROXY_PATH) return;

  let upstreamUrl;
  try {
    const origin = new URL(request.headers.origin);
    upstreamUrl = new URL(localUrl.searchParams.get('target'));
    if (origin.host !== request.headers.host || !['http:', 'https:'].includes(origin.protocol)) {
      throw new Error('Unexpected browser origin');
    }
    if (upstreamUrl.protocol !== 'wss:' || !upstreamUrl.hostname || upstreamUrl.hash) {
      throw new Error('Invalid upstream WebSocket URL');
    }
  } catch {
    sendError(browserSocket, 403, 'Forbidden');
    return;
  }

  const httpsUrl = new URL(upstreamUrl);
  httpsUrl.protocol = 'https:';
  const headers = { ...request.headers, host: upstreamUrl.host };
  delete headers.origin;

  const upstreamRequest = https.request(httpsUrl, { headers, method: 'GET' });
  upstreamRequest.setTimeout(15000, () => upstreamRequest.destroy(new Error('WebSocket handshake timed out')));
  upstreamRequest.on('upgrade', (response, upstreamSocket, upstreamHead) => {
    browserSocket.write(responseHead(response));
    if (browserHead.length) upstreamSocket.write(browserHead);
    if (upstreamHead.length) browserSocket.write(upstreamHead);
    browserSocket.on('error', () => upstreamSocket.destroy());
    upstreamSocket.on('error', () => browserSocket.destroy());
    browserSocket.on('close', () => upstreamSocket.destroy());
    upstreamSocket.on('close', () => browserSocket.destroy());
    browserSocket.pipe(upstreamSocket).pipe(browserSocket);
  });
  upstreamRequest.on('response', (response) => {
    browserSocket.write(responseHead(response));
    response.pipe(browserSocket);
    response.on('end', () => browserSocket.end());
  });
  upstreamRequest.on('error', () => sendError(browserSocket, 502, 'Bad Gateway'));
  browserSocket.on('close', () => upstreamRequest.destroy());
  upstreamRequest.end();
};

export default function ocppWebSocketProxy() {
  return {
    name: 'ocpp-websocket-proxy',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.on('upgrade', handleUpgrade);
    },
  };
}
