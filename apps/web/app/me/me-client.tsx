"use client";

import { useCallback } from "react";
import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { MeScreen } from "./me-screen";

export function MeClient() {
  const { getToken } = useAuth();
  const router = useRouter();
  const onRegistrationRequired = useCallback(() => router.replace("/register"), [router]);
  return <MeScreen getToken={getToken} onRegistrationRequired={onRegistrationRequired} />;
}
