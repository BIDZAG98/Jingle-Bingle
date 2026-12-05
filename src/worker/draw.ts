export interface AssignmentPair {
  giverId: string;
  receiverId: string;
}

function secureIndex(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 256) {
    throw new Error("Random range is invalid");
  }
  const limit = Math.floor(256 / maxExclusive) * maxExclusive;
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte); while (byte[0] >= limit);
  return byte[0] % maxExclusive;
}

/** Sattolo's algorithm produces one cryptographically shuffled cycle, so no one draws themselves. */
export function createDraw(participantIds: string[]): AssignmentPair[] {
  if (participantIds.length < 2) throw new Error("At least two participants are required");
  if (new Set(participantIds).size !== participantIds.length) throw new Error("Participant IDs must be unique");

  const receivers = [...participantIds];
  for (let i = receivers.length - 1; i > 0; i -= 1) {
    const j = secureIndex(i);
    [receivers[i], receivers[j]] = [receivers[j], receivers[i]];
  }
  return participantIds.map((giverId, index) => ({ giverId, receiverId: receivers[index] }));
}
