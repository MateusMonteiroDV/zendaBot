import { LoginUserInputDto, AuthOutputDto } from "../../dtos/AuthDto.js";
import { AppError } from "../../../domain/errors/AppError.js";
import { IUserRepository } from "../../../domain/repositories/IUserRepository.js";
import { IPasswordHasher, ITokenService } from "../../../domain/repositories/ISecurityService.js";

export class LoginUserUseCase {
  constructor(
    private users: IUserRepository,
    private passwords: IPasswordHasher,
    private tokens: ITokenService
  ) {}

  async execute(input: LoginUserInputDto): Promise<AuthOutputDto> {
    const invalid = new AppError("Email ou senha inválidos.", 401);
    if (typeof input?.email !== "string" || typeof input.password !== "string" ||
        !input.password || Buffer.byteLength(input.password) > 72) throw invalid;

    const user = await this.users.findByEmail(input.email.trim().toLowerCase());
    if (!user || !await this.passwords.compare(input.password, user.passwordHash)) throw invalid;

    const { id, name, email } = user;
    return { token: await this.tokens.encode({ id, email }), user: { id, name, email } };
  }
}
