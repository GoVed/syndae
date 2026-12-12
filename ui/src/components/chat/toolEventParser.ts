import { ParsedToolEvent, ParsedAggregatedToolEvent, AggregatedSubEvent } from './types';

function formatProtocol(p: string): string {
  const token = p.split('/')[0].trim();
  if (!token) return 'External';
  const hasMixedCase = token !== token.toLowerCase() && token !== token.toUpperCase();
  if (hasMixedCase) return token;
  const lower = token.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function cleanToolEventText(raw: string): string {
  let s = raw
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
  s = s.replace(/\[Link\s*#\d+:[^\]]*\]\([^)]+\)/gi, '');
  s = s
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

export function parseToolEvent(content: string): ParsedToolEvent | null {
  if (
    !content.startsWith('[EXTERNAL') &&
    !content.startsWith('[INCOMING TOOL EVENT') &&
    !content.startsWith('[NOTIFICATION: INCOMING') &&
    !content.startsWith('🔔')
  ) {
    return null;
  }

  let protocol = 'External';
  const protoMatch =
    content.match(/\[INCOMING TOOL EVENT:\s*([^\]]+)\]/i) ||
    content.match(/Incoming\s+([A-Za-z0-9_-]+)\s+(?:Group\s+)?(?:Message|Event)/i) ||
    content.match(/\[EXTERNAL\s+([A-Za-z0-9_-]+)/i) ||
    content.match(/\[NOTIFICATION:\s*INCOMING\s+([A-Za-z0-9_-]+)/i);
  if (protoMatch) {
    protocol = formatProtocol(protoMatch[1]);
  }

  let senderName = '';
  let channel = '';
  let messageText = '';

  const senderMatch =
    content.match(/(?:•\s*Sender:|\bSender:|\bFrom:)\s*([^\n]+)/i) ||
    content.match(/from\s+'([^']+)'/i) ||
    content.match(/Source:\s*([^\n]+)/i);
  if (senderMatch) senderName = senderMatch[1].trim();

  const channelMatch =
    content.match(/(?:•\s*Recipient \/ Channel:|•\s*Channel:|\bChannel:)\s*([^\n]+)/i) ||
    content.match(/in\s+'([^']+)'/i) ||
    content.match(/\(ID:\s*([^\)]+)\)/i);
  if (channelMatch) channel = channelMatch[1].trim();

  const isGroup =
    /group/i.test(channel) ||
    /Incoming\s+[A-Za-z0-9_-]+\s+Group\s+/i.test(content) ||
    /"is_group"\s*:\s*true/i.test(content);

  const msgContentMatch =
    content.match(/(?:•\s*Action:|\bAction:)\s*([^\n]+)/i) ||
    content.match(/(?:•\s*Message Content:|\bMessage Content:|\bMessage:)\s*"([^"]+)"/i) ||
    content.match(/(?:•\s*Message Content:|\bMessage Content:|\bMessage:)\s*([^\n]+)/i) ||
    content.match(/\n"([^"]+)"\n/);
  if (msgContentMatch) {
    messageText = cleanToolEventText(msgContentMatch[1].trim());
  } else {
    const jsonMsgMatch = content.match(/"message":\s*"((?:\\.|[^"\\])*)"/);
    if (jsonMsgMatch) messageText = cleanToolEventText(jsonMsgMatch[1].trim());
  }

  let replyTo = '';
  const replyMatch =
    content.match(/(?:•\s*Replying To:|•\s*Replying to:|\bReplying To:|\bReplying to:)\s*"([^"]+)"(?:\s*\((?:by\s+)?([^)]+)\))?/i) ||
    content.match(/(?:•\s*Replying To:|•\s*Replying to:|\bReplying To:|\bReplying to:)\s*([^\n]+)/i);
  if (replyMatch) {
    if (replyMatch[2]) {
      replyTo = `"${replyMatch[1].trim()}" (${replyMatch[2].trim()})`;
    } else {
      replyTo = replyMatch[1].trim().replace(/^"|"$/g, '');
    }
  }

  return {
    protocol,
    senderName: senderName || 'External Contact',
    channel: channel || (isGroup ? 'Group Chat' : 'Direct Chat'),
    messageText: messageText || '(Event or media received)',
    isGroup,
    replyTo: replyTo || undefined,
    rawContent: content,
  };
}

export function parseAggregatedToolEvent(content: string): ParsedAggregatedToolEvent | null {
  if (!content || !content.trim().startsWith('[AGGREGATED INCOMING TOOL EVENTS')) {
    return null;
  }

  const noticeMatch = content.match(/\[Notice:\s*([^\]]+)\]/i);
  const notice = noticeMatch ? noticeMatch[1].trim() : undefined;

  const matches = [...content.matchAll(/---\s*\[Event\s+(\d+)(?:\/(\d+))?:\s*([^|\]]+)(?:\s*\|\s*([^\]]+))?\]\s*---/gi)];
  if (matches.length === 0) return null;

  const events: AggregatedSubEvent[] = [];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const eventIndex = parseInt(match[1], 10);
    const totalEvents = match[2] ? parseInt(match[2], 10) : matches.length;
    const protocol = formatProtocol(match[3]);
    const timestamp = match[4]?.trim();

    const startIndex = match.index! + match[0].length;
    const endIndex = i + 1 < matches.length ? matches[i + 1].index! : content.length;
    let block = content.slice(startIndex, endIndex);
    block = block.replace(/\[Instruction:[\s\S]*?\]/gi, '').trim();

    const senderMatch = block.match(/(?:Sender|From):\s*([^\n]+)/i);
    const senderName = senderMatch ? senderMatch[1].trim() : 'External Contact';

    const channelMatch = block.match(/(?:Channel|Recipient \/ Channel):\s*([^\n]+)/i);
    const channel = channelMatch ? channelMatch[1].trim() : '';
    const isGroup = /group/i.test(channel);

    const replyMatch = block.match(/(?:Replying to|Replying To):\s*([^\n]+)/i);
    const replyTo = replyMatch ? replyMatch[1].trim() : undefined;

    const mentionsMatch = block.match(/Mentions:\s*([^\n]+)/i);
    const mentions = mentionsMatch ? mentionsMatch[1].trim() : undefined;

    const attachmentMatch = block.match(/Attachment:\s*([^\n]+)/i);
    const attachment = attachmentMatch ? attachmentMatch[1].trim() : undefined;

    let messageText = '';
    const msgMatch = block.match(/\bMessage:\s*([\s\S]*)$/i);
    if (msgMatch) {
      let raw = msgMatch[1].trim();
      if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
        raw = raw.slice(1, -1).trim();
      } else if (raw.startsWith('"')) {
        raw = raw.replace(/^"|"$/g, '').trim();
      }
      messageText = raw;
    }

    events.push({
      eventIndex,
      totalEvents,
      protocol,
      timestamp,
      senderName,
      channel,
      isGroup,
      messageText: messageText || '(Event or media received)',
      replyTo,
      mentions,
      attachment,
    });
  }

  const uniqueProtocols = Array.from(new Set(events.map(e => e.protocol)));
  const protocol = uniqueProtocols.length === 1 ? uniqueProtocols[0] : 'Multi-Protocol';
  const isGroup = events.some(e => e.isGroup);
  const channel = events[0]?.channel || 'External Channel';

  return {
    totalCount: events.length,
    protocol,
    channel,
    isGroup,
    notice,
    events,
    rawContent: content,
  };
}
