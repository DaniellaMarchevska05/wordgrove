import { AIMessage, type BaseMessage } from "@langchain/core/messages";
// Keep whole human turns and complete tool-call/result groups. A failed checkpoint
// may contain an unresolved call; it must not poison the next provider request.
export function safeHistory(messages: BaseMessage[], maxTurns = 4) {
  const turns: BaseMessage[][] = [];
  for (const message of messages) {
    if (message._getType() === "human") turns.push([]);
    if (turns.length) turns.at(-1)!.push(message);
  }
  const selected = turns.slice(-maxTurns).flat();
  const result: BaseMessage[] = [];
  for (let index = 0; index < selected.length; index++) {
    const message = selected[index];
    if (message._getType() === "tool") continue;
    const calls = (message as AIMessage).tool_calls;
    if (message._getType() === "ai" && calls?.length) {
      const following = selected.slice(index + 1, index + 1 + calls.length);
      const ids = new Set(
        following
          .filter((m) => m._getType() === "tool")
          .map((m) => (m as unknown as { tool_call_id: string }).tool_call_id),
      );
      if (calls.every((call) => ids.has(call.id!))) {
        result.push(message, ...following);
        index += calls.length;
      }
      continue;
    }
    result.push(message);
  }
  return result;
}
