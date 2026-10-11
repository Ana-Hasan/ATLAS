import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { RegisterClient } from "./register-client";

export default async function RegisterPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=%2Fregister");
  return <main className="auth-page"><RegisterClient /></main>;
}
