export const automaticMeaningContract = "manual-meaning-v2";
export const meaningTerm = (value: string) => value.trim().normalize("NFC");
export const automaticMeaningSeed = (profileId: string, term: string) =>
  JSON.stringify([automaticMeaningContract, profileId, meaningTerm(term)]);
export function meaningUuid(bytes: Uint8Array) {
  const hash = bytes.slice(0, 16);
  hash[6] = (hash[6] & 15) | 128;
  hash[8] = (hash[8] & 63) | 128;
  const hex = Array.from(hash, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Stable across tabs, rows, visits and level changes; never folds case/accents. */
export async function automaticMeaningId(profileId: string, value: string) {
  const term = meaningTerm(value);
  if (!term || term.length > 100 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(term))
    throw new Error("Enter a single word or phrase of up to 100 characters.");
  const hash = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(automaticMeaningSeed(profileId, term)),
    ),
  ).slice(0, 16);
  return meaningUuid(hash);
}
