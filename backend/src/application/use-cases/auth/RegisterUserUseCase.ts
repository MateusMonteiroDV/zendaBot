import { randomUUID } from "node:crypto";
import { RegisterUserInputDto, AuthOutputDto } from "../../dtos/AuthDto.js";
import { User } from "../../../domain/entities/User.js";
import { Tenant } from "../../../domain/entities/Tenant.js";
import { AppError } from "../../../domain/errors/AppError.js";
import { IUserRepository } from "../../../domain/repositories/IUserRepository.js";
import { ITenantRepository } from "../../../domain/repositories/ITenantRepository.js";
import { IPasswordHasher, ITokenService } from "../../../domain/repositories/ISecurityService.js";

export class RegisterUserUseCase {
  constructor(
    private users: IUserRepository,
    private tenants: ITenantRepository,
    private passwords: IPasswordHasher,
    private tokens: ITokenService
  ) {}

  async execute(input: RegisterUserInputDto): Promise<AuthOutputDto> {
    if (typeof input?.name !== "string" || !input.name.trim() ||
        typeof input.email !== "string" || !User.isValidEmail(input.email.trim()) ||
        (input.businessName != null && typeof input.businessName !== "string") ||
        (input.calendarId != null && typeof input.calendarId !== "string")) {
      throw new AppError("Dados de cadastro inválidos.");
    }
    if (typeof input.password !== "string" || input.password.length < 6 ||
        Buffer.byteLength(input.password) > 72 || !input.password.trim()) {
      throw new AppError("A senha deve ter pelo menos 6 caracteres e no máximo 72 bytes.");
    }

    const email = input.email.trim().toLowerCase();
    if (await this.users.findByEmail(email)) throw new AppError("Email already exists");

    const id = randomUUID();
    const name = input.name.trim();
    const calendar = Tenant.defaultCalendarConfig();
    if (input.calendarId?.trim()) calendar.calendarId = input.calendarId.trim();
    await this.users.save(new User(id, name, email, await this.passwords.hash(input.password)));
    await this.tenants.save(new Tenant(id, name, email, input.businessName?.trim() || name, calendar));
    return { token: await this.tokens.encode({ id, email }), user: { id, name, email } };
  }
}
