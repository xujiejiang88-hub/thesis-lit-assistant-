import type { ButtonHTMLAttributes } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'danger';
}

export function Button({ variant = 'ghost', className, type = 'button', ...props }: ButtonProps) {
  const classes = ['btn', variant, className].filter(Boolean).join(' ');
  return <button type={type} className={classes} {...props} />;
}
