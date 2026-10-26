"use client";
import { createContext, useContext, useMemo } from "react";
import { api } from "./types";
export const ProfileContext = createContext<string | undefined>(undefined);
export function useProfileApi() {
  const profileId = useContext(ProfileContext);
  return useMemo(
    () =>
      <T,>(route: string, body?: unknown) =>
        api<T>(route, body, profileId),
    [profileId],
  );
}
export function profileKey(base: string, id: string) {
  return `${base}:profile:${id}`;
}
