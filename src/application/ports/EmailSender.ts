/**
 * HEXAGONAL: porta de saída (driven port) para envio de notificações.
 *
 * Ela fala a língua do NEGÓCIO ("envie o código de verificação", "envie o
 * código de login"), não a da ferramenta ("host", "porta SMTP"). Nasceu
 * como `EmailSender` na Aula 09 e cresceu: na prática é uma porta de
 * notificação, com dois canais hoje (console e e-mail) e espaço para
 * outros (SMS, push) amanhã.
 *
 * Cada estratégia é um adaptador diferente que implementa esta interface:
 *   - `adapters/email/ConsoleEmailSender.ts`    -> imprime no console
 *   - `adapters/email/NodemailerEmailSender.ts` -> envia via SMTP
 */
export interface EmailSender {
  sendVerificationCode(to: { name: string; email: string }, code: string): Promise<void>;
  /** Código de 6 dígitos da segunda etapa do login. */
  sendLoginCode(to: { name: string; email: string }, code: string): Promise<void>;
}
