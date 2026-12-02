import type { EmailSender } from '../../application/ports/EmailSender.js';

/**
 * HEXAGONAL: adaptador secundário — estratégia "console".
 * Útil em desenvolvimento e em aula: nenhum servidor SMTP é necessário,
 * o código aparece no terminal onde a API está rodando.
 */
export class ConsoleEmailSender implements EmailSender {
  async sendVerificationCode(to: { name: string; email: string }, code: string): Promise<void> {
    this.print('E-MAIL (console) — verificação de cadastro', 'Seu código de verificação', to, code);
  }

  async sendLoginCode(to: { name: string; email: string }, code: string): Promise<void> {
    this.print('NOTIFICAÇÃO (console) — código de login', 'Seu código de acesso', to, code);
  }

  private print(title: string, subject: string, to: { name: string; email: string }, code: string): void {
    console.log(`──────────── ${title} ────────────`);
    console.log(`Para:    ${to.name} <${to.email}>`);
    console.log(`Assunto: ${subject}`);
    console.log(`Código:  ${code}`);
    console.log('──────────────────────────────────────────');
  }
}
