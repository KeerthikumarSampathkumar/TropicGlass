import { age } from '../age';
import { h, link } from '../dom';
import { t } from '../i18n';

export const missing = (title: string) =>
  h('section', { class: 'empty' }, h('h1', {}, title), h('p', { class: 'lede' }, t('missing_body')), h('p', {}, link('#/methods', t('methods_status'))));

/** A plain explanation for younger readers. Adults get nothing extra. */
export const simply = (topic: 'home' | 'seasons' | 'trend' | 'ahead' | 'emissions' | 'water' | 'forest' | 'global') =>
  age !== 'adult' && h('p', { class: 'simple' }, t(`simple_${age}_${topic}`));
