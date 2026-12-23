/** Longitud del PIN de acceso. Fue de 4 hasta 2.63.0. */
export const PIN_LENGTH = 6;

/** Longitud del código de recuperación que llega por email (no es el PIN). */
export const OTP_LENGTH = 6;

/** `PinInput` deja huecos mientras se escribe: solo vale si son todo dígitos. */
export function isPinComplete(value: string, length: number = PIN_LENGTH): boolean {
  return new RegExp(`^\\d{${length}}$`).test(value);
}
