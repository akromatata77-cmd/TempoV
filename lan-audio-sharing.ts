import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import StaticServer from 'react-native-static-server';

export type SharedTrack = {
  name: string;
  title?: string;
  artist?: string;
  album?: string;
  size?: number;
  duration?: number;
};

export type PlaybackSnapshot = {
  playing: boolean;
  position: number;
};

export type JoinedAudioSession = {
  mediaUrl: string;
  controlUrl: string;
  track: SharedTrack;
};

export type LocalAudioSession = {
  pairingCode: string;
  controlUrl: string;
  publish: (snapshot: PlaybackSnapshot) => Promise<void>;
  stop: () => Promise<void>;
};

function isPrivateIPv4(address: string) {
  const octets = address.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  const [first, second] = octets;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
}

function isSharedTrack(value: unknown): value is SharedTrack {
  if (!value || typeof value !== 'object') return false;
  const track = value as Record<string, unknown>;
  return (
    typeof track.name === 'string' &&
    (track.title === undefined || typeof track.title === 'string') &&
    (track.artist === undefined || typeof track.artist === 'string') &&
    (track.album === undefined || typeof track.album === 'string') &&
    (track.size === undefined || (typeof track.size === 'number' && track.size >= 0)) &&
    (track.duration === undefined ||
      (typeof track.duration === 'number' && Number.isFinite(track.duration) && track.duration >= 0))
  );
}

function isPlaybackSnapshot(value: unknown): value is PlaybackSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Record<string, unknown>;
  return (
    typeof snapshot.playing === 'boolean' &&
    typeof snapshot.position === 'number' &&
    Number.isFinite(snapshot.position) &&
    snapshot.position >= 0
  );
}

export async function createLocalAudioSession(
  sourceUri: string,
  track: SharedTrack,
): Promise<LocalAudioSession> {
  const token = Crypto.randomUUID();
  const directory = new Directory(Paths.cache, `tempo-share-${token}`);
  directory.create({ intermediates: true, idempotent: true });

  const mediaFile = new File(directory, `${token}.mp3`);
  const controlFile = new File(directory, `${token}.json`);
  const indexFile = new File(directory, 'index.html');
  let server: StaticServer | undefined;
  let serverStarted = false;

  try {
    await new File(sourceUri).copy(mediaFile);
    if (!mediaFile.exists || mediaFile.size === 0) {
      throw new Error('Le morceau n’a pas pu être préparé pour le partage.');
    }

    controlFile.create({ intermediates: true, overwrite: true });
    await controlFile.write(
      JSON.stringify({ playing: false, position: 0 }),
    );
    indexFile.create({ intermediates: true, overwrite: true });
    await indexFile.write('<!doctype html><title>TempoV</title>');

    server = new StaticServer(0, directory.uri.replace(/^file:\/\//, ''), {
      localOnly: false,
      keepAlive: true,
    });
    const origin = await server.start();
    serverStarted = true;
    const serverUrl = new URL(origin);
    if (
      serverUrl.protocol !== 'http:' ||
      !isPrivateIPv4(serverUrl.hostname) ||
      !serverUrl.port
    ) {
      throw new Error('TempoV ne peut diffuser que sur un réseau Wi-Fi local compatible.');
    }

    const baseUrl = serverUrl.origin;
    const sharedTrack: SharedTrack = {
      name: track.name,
      title: track.title,
      artist: track.artist,
      album: track.album,
      size: track.size,
      duration: track.duration,
    };
    const pairingCode = JSON.stringify({ version: 1, host: baseUrl, token, track: sharedTrack });
    let stopped = false;

    return {
      pairingCode,
      controlUrl: `${baseUrl}/${token}.json`,
      publish: async (snapshot) => {
        if (stopped) throw new Error('La session de partage est terminée.');
        if (!isPlaybackSnapshot(snapshot)) {
          throw new Error('La position de lecture partagée est invalide.');
        }
        await controlFile.write(JSON.stringify(snapshot));
      },
      stop: async () => {
        if (stopped) return;
        stopped = true;
        try {
          await server?.stop();
        } finally {
          if (directory.exists) directory.delete();
        }
      },
    };
  } catch (error) {
    if (server && serverStarted) await server.stop();
    if (directory.exists) directory.delete();
    throw error;
  }
}

export function parseAudioSessionCode(value: string): JoinedAudioSession {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error('Ce QR code ne contient pas de session TempoV valide.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Ce QR code ne contient pas de session TempoV valide.');
  }

  const payload = parsed as Record<string, unknown>;
  if (
    payload.version !== 1 ||
    typeof payload.host !== 'string' ||
    typeof payload.token !== 'string' ||
    !/^[0-9a-f-]{36}$/i.test(payload.token) ||
    !isSharedTrack(payload.track)
  ) {
    throw new Error('Ce QR code ne contient pas de session TempoV valide.');
  }

  let host: URL;
  try {
    host = new URL(payload.host);
  } catch {
    throw new Error('L’adresse de la session n’est pas valide.');
  }

  if (
    host.protocol !== 'http:' ||
    !isPrivateIPv4(host.hostname) ||
    !host.port ||
    host.pathname !== '/' ||
    host.search !== '' ||
    host.hash !== '' ||
    host.username !== '' ||
    host.password !== ''
  ) {
    throw new Error('Le QR code doit provenir d’un appareil du même réseau Wi-Fi.');
  }

  return {
    mediaUrl: `${host.origin}/${payload.token}.mp3`,
    controlUrl: `${host.origin}/${payload.token}.json`,
    track: payload.track,
  };
}

export function parsePlaybackSnapshot(value: unknown): PlaybackSnapshot | null {
  return isPlaybackSnapshot(value) ? value : null;
}
