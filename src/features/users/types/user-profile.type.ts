import type { User } from "../entities/user.entity.js";

export type UserProfile = Pick<User, "id" | "email">;
export type UserCredentials = Pick<User, "id" | "passwordHash" | "emailVerifiedAt" | "credentialVersion">;
