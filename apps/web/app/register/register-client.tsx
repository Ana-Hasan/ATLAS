"use client";

import { useCallback } from "react";
import { useAuth, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { RegisterScreen } from "./register-screen";

export function RegisterClient() {
  const { getToken } = useAuth();
  const { user } = useUser();
  const router = useRouter();
  const onRegistered = useCallback(() => router.replace("/me"), [router]);
  const onAlreadyRegistered = useCallback(() => router.replace("/me"), [router]);

  return <RegisterScreen
    getToken={getToken}
    displayName={user?.fullName ?? ""}
    onRegistered={onRegistered}
    onAlreadyRegistered={onAlreadyRegistered}
  />;
}
