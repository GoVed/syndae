import { describe, it, expect } from 'vitest';
import {
  extractOptionsAndContent,
  extractThoughtAndContent,
  extractSuggestedTitle,
  parseToolEvent,
  parseAggregatedToolEvent,
} from '../components/ChatView';

describe('ChatView Parsing Utilities', () => {
  it('extractOptionsAndContent correctly parses tags, flags Other, and auto-appends Other if missing', () => {
    // Case 1: XML tags with explicit other
    const raw1 = `Welcome to Syndae!
<options>
<option>Software Engineer</option>
<option>DevOps / Cloud</option>
<option other="true">Other (custom role)...</option>
</options>`;

    const parsed1 = extractOptionsAndContent(raw1);
    expect(parsed1.content).toBe('Welcome to Syndae!');
    expect(parsed1.options.length).toBe(3);
    expect(parsed1.options[0].label).toBe('Software Engineer');
    expect(parsed1.options[0].isOther).toBeFalsy();
    expect(parsed1.options[2].label).toBe('Other (custom role)...');
    expect(parsed1.options[2].isOther).toBe(true);

    // Case 2: Markdown lines inside options and auto-appends Other
    const raw2 = `Select a tone:
<options>
- Concise & Technical
- Conversational
</options>`;

    const parsed2 = extractOptionsAndContent(raw2);
    expect(parsed2.content).toBe('Select a tone:');
    expect(parsed2.options.length).toBe(3); // 2 + auto-appended Other
    expect(parsed2.options[0].label).toBe('Concise & Technical');
    expect(parsed2.options[2].isOther).toBe(true);
  });

  it('extractOptionsAndContent does not get stuck at "keeping the" when <options> is mentioned in text', () => {
    const raw = `I should introduce myself warmly, keeping the <options> block consistent with the system instructions.

I'm Syndae, your personal assistant! I'm here to help with tasks and notes.

<options>
<option>Help me set a reminder</option>
<option>Jot down a quick note</option>
<`;
    const res = extractOptionsAndContent(raw);
    expect(res.content).toContain("I'm Syndae, your personal assistant!");
    expect(res.options.length).toBeGreaterThanOrEqual(2);
    expect(res.options[0].label).toBe('Help me set a reminder');
    expect(res.options[1].label).toBe('Jot down a quick note');
  });

  it('extractOptionsAndContent cleans multiple duplicate <options> blocks without leaking raw tags', () => {
    const raw = `Alex just asked, "whatssup!" — a classic casual opener!

<options>
<option>Translate and send: "Just checking in."</option>
<option>Send a waving sticker</option>
</options>

<options>
<option>Translate and send: "Just checking in."</option>
<option>Send a waving sticker</option>
</options>

<options>
<option>Translate and send: "Just checking in."</option>
<option>Send a waving sticker</option>
</options>`;

    const res = extractOptionsAndContent(raw);
    expect(res.content).toBe('Alex just asked, "whatssup!" — a classic casual opener!');
    expect(res.content).not.toContain('<options>');
    expect(res.content).not.toContain('</options>');
    expect(res.options.length).toBe(3); // 2 options + auto Other
    expect(res.options[0].label).toBe('Translate and send: "Just checking in."');
  });

  it('parseToolEvent parses standard, generic protocol, and legacy formats correctly', () => {
    // 1. Standard protocol-agnostic Syndae format
    const stdFormat = `[INCOMING TOOL EVENT: CHAT]
Sender: Sarah
Channel: Direct Chat (user-101)
Message: "Hey Operator, how are you doing?"`;
    const parsedStd = parseToolEvent(stdFormat);
    expect(parsedStd).not.toBeNull();
    expect(parsedStd?.protocol).toBe('Chat');
    expect(parsedStd?.senderName).toBe('Sarah');
    expect(parsedStd?.channel).toBe('Direct Chat (user-101)');
    expect(parsedStd?.messageText).toBe('Hey Operator, how are you doing?');
    expect(parsedStd?.isGroup).toBe(false);
    expect(parsedStd?.replyTo).toBeUndefined();

    // 1b. Standard format with Replying To quoted context
    const stdReplyFormat = `[INCOMING TOOL EVENT: CHAT]
Sender: Sarah
Channel: Direct Chat (user-101)
Replying To: "Want to grab coffee later?" (by Operator)
Message: "Yeah sure, let's meet at 4!"`;
    const parsedReply = parseToolEvent(stdReplyFormat);
    expect(parsedReply).not.toBeNull();
    expect(parsedReply?.protocol).toBe('Chat');
    expect(parsedReply?.senderName).toBe('Sarah');
    expect(parsedReply?.messageText).toBe("Yeah sure, let's meet at 4!");
    expect(parsedReply?.replyTo).toBe('"Want to grab coffee later?" (Operator)');

    // 2. Generic dynamically-registered tool protocol (e.g. Slack)
    const slackFormat = `[INCOMING TOOL EVENT: SLACK]
Sender: Alice
Channel: Group: #engineering
Message: "Build deployed successfully"`;
    const parsedSlack = parseToolEvent(slackFormat);
    expect(parsedSlack).not.toBeNull();
    expect(parsedSlack?.protocol).toBe('Slack');
    expect(parsedSlack?.senderName).toBe('Alice');
    expect(parsedSlack?.channel).toBe('Group: #engineering');
    expect(parsedSlack?.messageText).toBe('Build deployed successfully');
    expect(parsedSlack?.isGroup).toBe(true);

    // 3. Bell legacy format
    const bellFormat = `🔔 **Incoming WhatsApp Message from 'Tech News' (ID: 120363000000000002@newsletter):**
"Release v2.0 is now live!"

Raw Metadata:
\`\`\`json
{"from": "120363000000000002@newsletter"}
\`\`\``;
    const parsedBell = parseToolEvent(bellFormat);
    expect(parsedBell).not.toBeNull();
    expect(parsedBell?.protocol).toBe('WhatsApp');
    expect(parsedBell?.senderName).toBe('Tech News');
    expect(parsedBell?.channel).toBe('120363000000000002@newsletter');
    expect(parsedBell?.messageText).toBe('Release v2.0 is now live!');

    // 4. Historical format
    const histFormat = `[INCOMING TOOL EVENT: messenger/new_message]
Source: Sarah (user-101)
Payload:
{
  "sender": "user-101",
  "pushName": "Sarah",
  "message": "hello syndae!"
}`;
    const parsedHist = parseToolEvent(histFormat);
    expect(parsedHist).not.toBeNull();
    expect(parsedHist?.protocol).toBe('Messenger');
    expect(parsedHist?.senderName).toBe('Sarah (user-101)');
    expect(parsedHist?.messageText).toBe('hello syndae!');
  });

  it('extractSuggestedTitle extracts title and strips tag from content', () => {
    const raw = `Here is your summary of the meeting.\n\n<title>Team Sprint Planning</title>`;
    const { content, title } = extractSuggestedTitle(raw);
    expect(content).toBe('Here is your summary of the meeting.');
    expect(title).toBe('Team Sprint Planning');
  });

  it('extractSuggestedTitle ignores generic placeholders', () => {
    const raw = `Let's start!\n<title>"New Mission Workspace"</title>`;
    const { content, title } = extractSuggestedTitle(raw);
    expect(content).toBe("Let's start!");
    expect(title).toBeNull();
  });

  it('extractThoughtAndContent strips <title> tags from final rendered content', () => {
    const raw = `<think>Internal thoughts</think>I have completed the task.\n\n<title>File Backup Completed</title>`;
    const { thought, content } = extractThoughtAndContent(raw);
    expect(thought).toBe('Internal thoughts');
    expect(content).toBe('I have completed the task.');
    expect(content).not.toContain('<title>');
    expect(content).not.toContain('File Backup Completed');
  });

  it('parseAggregatedToolEvent parses multi-event burst with sender, timestamps, replyTo, and notices', () => {
    const raw = `[AGGREGATED INCOMING TOOL EVENTS (2 updates received in burst)]:

[Notice: 1 earlier rapid message(s) omitted to preserve LLM context window]

--- [Event 1/2: CHAT | 2026-10-22 20:46:08 UTC] ---
Sender: Alex
Channel: Group: Study Group (group-study-101)
Replying to: "Are we meeting today?" (by Sam)
Mentions: @Sam [YOU WERE TAGGED]
Message: "I thought today's meeting was canceled"

--- [Event 2/2: CHAT | 2026-10-22 20:46:11 UTC] ---
Sender: Alex
Channel: Group: Study Group (group-study-101)
Message: "🤔"

[Instruction: Address all recent messages above in a single cohesive response.]`;

    const parsed = parseAggregatedToolEvent(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.totalCount).toBe(2);
    expect(parsed?.protocol).toBe('Chat');
    expect(parsed?.isGroup).toBe(true);
    expect(parsed?.channel).toBe('Group: Study Group (group-study-101)');
    expect(parsed?.notice).toBe('1 earlier rapid message(s) omitted to preserve LLM context window');
    expect(parsed?.events.length).toBe(2);

    expect(parsed?.events[0].senderName).toBe('Alex');
    expect(parsed?.events[0].timestamp).toBe('2026-10-22 20:46:08 UTC');
    expect(parsed?.events[0].replyTo).toBe('"Are we meeting today?" (by Sam)');
    expect(parsed?.events[0].mentions).toBe('@Sam [YOU WERE TAGGED]');
    expect(parsed?.events[0].messageText).toBe("I thought today's meeting was canceled");

    expect(parsed?.events[1].senderName).toBe('Alex');
    expect(parsed?.events[1].timestamp).toBe('2026-10-22 20:46:11 UTC');
    expect(parsed?.events[1].messageText).toBe('🤔');
  });
});
