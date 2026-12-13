import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { ITokenService, TokenPayload } from "../../domain/repositories/ISecurityService.js";
import { AppError } from "../../domain/errors/AppError.js";

export class JwtTokenService implements ITokenService {
  private secret: string;

  constructor(secret?: string) {
    const key = secret || process.env.JWT_SECRET_KEY;
    if (!key && process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET_KEY is required in production");
    }
    this.secret = key || randomBytes(32).toString("hex");
  }

  async encode(payload: TokenPayload): Promise<string> {
    return jwt.sign(payload, this.secret, { expiresIn: "7d" });
  }

  async decode(token: string): Promise<TokenPayload> {
    try {
      const decoded = jwt.verify(token, this.secret) as TokenPayload;
      return decoded;
    } catch {
      throw new AppError("Invalid or expired token", 401);
    }
  }
}
