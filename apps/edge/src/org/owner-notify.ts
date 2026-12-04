import type { Env } from '../util';
import type { OrgChatMessage } from './tools';

export interface RiwaqRoomEvent {
  messageId: string;
}

const MAX_RECENT_EVENTS = 2000;
const recentlySent = new Set<string>();
const inFlight = new Set<string>();

function isCueMessage(message: OrgChatMessage): boolean {
  return (
    message.author.trim().replace(/^mcp:/i, '').trim().toLowerCase() === 'cue'
  );
}

function rememberSent(id: string) {
  recentlySent.add(id);
  while (recentlySent.size > MAX_RECENT_EVENTS) {
    const oldest = recentlySent.values().next().value;
    if (oldest === undefined) break;
    recentlySent.delete(oldest);
  }
}

/** Notify once after a room message is persisted; the webhook receives its ID only, never its contents. */
export async function sendRiwaqRoomEvent(
  env: Pick<Env, 'RIWAQ_OWNER_MESSAGE_WEBHOOK'>,
  message: OrgChatMessage,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const raw = env.RIWAQ_OWNER_MESSAGE_WEBHOOK;
  if (!raw || isCueMessage(message)) return false;
  if (recentlySent.has(message.id) || inFlight.has(message.id)) return true;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;

  const event: RiwaqRoomEvent = { messageId: message.id };
  inFlight.add(message.id);
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': message.id,
      },
      body: JSON.stringify(event),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.log(`riwaq-event delivery failed: ${response.status}`);
      return false;
    }
    rememberSent(message.id);
    return true;
  } catch (error) {
    console.log(
      `riwaq-event delivery failed: ${error instanceof Error ? error.name : 'error'}`,
    );
    return false;
  } finally {
    inFlight.delete(message.id);
  }
}
