import type { GaijinProfile } from "./gaijin-model";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
const key = (owner: string) =>
  "wt-gaijin-profile-v1:" + bytesToHex(sha256(new TextEncoder().encode(owner)));
export function readGaijinProfile(owner: string, uid: string): GaijinProfile | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(owner)) || "null");
    return value?.owner === owner &&
      value.profile?.uid === uid &&
      Array.isArray(value.profile.units) &&
      Array.isArray(value.profile.owned)
      ? value.profile
      : null;
  } catch {
    return null;
  }
}
export function saveGaijinProfile(owner: string, profile: GaijinProfile | null) {
  try {
    if (profile) {
      const previous = readGaijinProfile(owner, profile.uid);
      if (previous && Date.parse(previous.fetchedAt) > Date.parse(profile.fetchedAt)) return;
      localStorage.setItem(key(owner), JSON.stringify({ owner, profile }));
    } else localStorage.removeItem(key(owner));
  } catch {
    /* A failed display cache must not discard the live response. */
  }
}
