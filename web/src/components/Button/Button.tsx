import type { ComponentProps } from 'react';
import { cx } from '../../lib/cx';
import styles from './Button.module.css';

type Props = ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'quiet';
};

/** A button in one of the app's three looks. type defaults to "button", never "submit". */
export function Button({ variant = 'secondary', className, type = 'button', ...props }: Props) {
  return (
    <button type={type} className={cx(styles.button, styles[variant], className)} {...props} />
  );
}
