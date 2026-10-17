/** Android по умолчанию подставляет HTTP Origin сервера; используем общий доверенный origin клиентов. */
export class NativeWebSocket extends globalThis.WebSocket {
  constructor(url) {
    super(url, [], { headers: { Origin: 'app://messenger' } });
  }
}
