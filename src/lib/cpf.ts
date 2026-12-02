// =============================================================================
// CPF/CNPJ — validação (dígitos verificadores) e máscara de exibição.
// Funções puras, sem dependências: usadas no client (form) e no server (signup).
//
// LGPD — modelo "passa e descarta": o documento é coletado, validado e enviado
// direto ao provedor de pagamento. NUNCA é persistido no banco nem logado.
// =============================================================================

/** Mantém só dígitos. */
export function onlyDigits(value: string): string {
  return (value ?? '').replace(/\D/g, '')
}

function isValidCpf(cpf: string): boolean {
  if (cpf.length !== 11) return false
  if (/^(\d)\1{10}$/.test(cpf)) return false // todos os dígitos iguais

  let sum = 0
  for (let i = 0; i < 9; i++) sum += parseInt(cpf[i], 10) * (10 - i)
  let d1 = (sum * 10) % 11
  if (d1 === 10) d1 = 0
  if (d1 !== parseInt(cpf[9], 10)) return false

  sum = 0
  for (let i = 0; i < 10; i++) sum += parseInt(cpf[i], 10) * (11 - i)
  let d2 = (sum * 10) % 11
  if (d2 === 10) d2 = 0
  return d2 === parseInt(cpf[10], 10)
}

function isValidCnpj(cnpj: string): boolean {
  if (cnpj.length !== 14) return false
  if (/^(\d)\1{13}$/.test(cnpj)) return false

  const digit = (len: 12 | 13): number => {
    const weights =
      len === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let sum = 0
    for (let i = 0; i < len; i++) sum += parseInt(cnpj[i], 10) * weights[i]
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }

  if (digit(12) !== parseInt(cnpj[12], 10)) return false
  return digit(13) === parseInt(cnpj[13], 10)
}

/** True se for um CPF (11 díg.) ou CNPJ (14 díg.) válido. Aceita com ou sem máscara. */
export function isValidCpfCnpj(value: string): boolean {
  const d = onlyDigits(value)
  if (d.length === 11) return isValidCpf(d)
  if (d.length === 14) return isValidCnpj(d)
  return false
}

/** Formata progressivamente para CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00). */
export function maskCpfCnpj(value: string): string {
  const d = onlyDigits(value).slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }
  return d
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}
