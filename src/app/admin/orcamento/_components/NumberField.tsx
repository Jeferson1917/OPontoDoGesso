import { useState, type InputHTMLAttributes } from 'react';

interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'onBlur'> {
  value: number | null | undefined;
  onValueChange: (value: number | undefined) => void; // undefined: campo vazio
}

// Campo numérico que pode ficar vazio. Enquanto a pessoa digita, mostra o que foi digitado;
// ao sair, mostra o valor que o orçamento está usando de fato.
export function NumberField({ value, onValueChange, ...props }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      {...props}
      type="number"
      value={draft ?? value ?? ''}
      onChange={(e) => {
        setDraft(e.target.value);
        onValueChange(e.target.value === '' ? undefined : Number(e.target.value));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
