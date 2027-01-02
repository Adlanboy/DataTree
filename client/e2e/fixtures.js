import { expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

export async function account(request) {
  const username="dt"+randomUUID().slice(0,8);
  const result=await request.post("/api/auth/register",{data:{username,name:username,email:username+"@example.org",password:randomUUID()}});
  expect(result.status()).toBe(201);
  const {token,user}=await result.json();
  return {token,user,headers:{Authorization:"Bearer "+token}};
}

export {tone} from "./tone.js";
