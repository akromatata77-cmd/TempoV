declare module 'react-native-static-server' {
  export default class StaticServer {
    constructor(
      port?: number,
      root?: string,
      options?: { localOnly?: boolean; keepAlive?: boolean },
    );
    start(): Promise<string>;
    stop(): Promise<void>;
  }
}

declare module 'qrcode/lib/core/qrcode' {
  import type { QRCode, QRCodeOptions, QRCodeSegment } from 'qrcode';

  export function create(text: string | QRCodeSegment[], options?: QRCodeOptions): QRCode;
}
