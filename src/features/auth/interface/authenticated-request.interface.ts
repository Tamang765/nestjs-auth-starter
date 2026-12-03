import type { IncomingMessage } from "node:http";
import type { UserProfile } from "../../users/types/user-profile.type.js";

export interface AuthenticatedRequest extends IncomingMessage {
  user: UserProfile;
  credentialVersion: number;
}
