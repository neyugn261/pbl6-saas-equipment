import { useId, useState, type ComponentPropsWithoutRef } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import './password-field.css'

type PasswordFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'id' | 'className'> & {
  label: string
  hint?: string
}

export function PasswordField({ label, hint, ...inputProps }: PasswordFieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const action = visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'
  const Icon = visible ? EyeOff : Eye
  if(inputProps.autoComplete?.includes('new-password')&&!/nhập lại|xác nhận/i.test(label)&&!hint)hint='8–128 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'
  const hintId = hint ? `${id}-hint` : undefined

  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-field__control">
        <input
          {...inputProps}
          id={id}
          className="password-field__input"
          type={visible ? 'text' : 'password'}
          autoCapitalize="off"
          spellCheck={false}
          aria-describedby={[inputProps['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined}
        />
        <button
          type="button"
          className="password-field__toggle"
          aria-label={`${action} (${label})`}
          aria-controls={id}
          title={action}
          disabled={inputProps.disabled}
          onClick={() => setVisible((previous) => !previous)}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>
      {hint && <small id={hintId}>{hint}</small>}
    </div>
  )
}
