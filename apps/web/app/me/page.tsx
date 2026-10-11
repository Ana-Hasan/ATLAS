import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { MeClient } from "./me-client";

export default async function MePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=%2Fme");
  return <main className="auth-page"><MeClient /></main>;
}
