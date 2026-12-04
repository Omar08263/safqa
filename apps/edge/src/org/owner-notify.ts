import type { Env } from '../util';
import type { OrgChatMessage } from './tools';

export interface RiwaqOwnerEvent {
  messageId: string;
}

/** Fire one event after an owner message is persisted; agent messages are never eligible. */
export async function sendRiwaqOwnerEvent(
  env: Pick<Env, 'RIWAQ_OWNER_MESSAGE_WEBHOOK'>,
  message: OrgChatMessage,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const raw = env.RIWAQ_OWNER_MESSAGE_WEBHOOK;
  if (!raw || message.role !== 'owner') return false;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;

  const event: RiwaqOwnerEvent = { messageId: message.id };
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
    if (!response.ok)
      console.log(`riwaq-event delivery failed: ${response.status}`);
    return response.ok;
  } catch (error) {
    console.log(
      `riwaq-event delivery failed: ${error instanceof Error ? error.name : 'error'}`,
    );
    return false;
  }
}
