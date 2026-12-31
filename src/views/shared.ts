import { h, link } from '../dom';
import { t } from '../i18n';

export const missing = (title: string) =>
  h('section', { class: 'empty' }, h('h1', {}, title), h('p', { class: 'lede' }, t('missing_body')), h('p', {}, link('#/methods', t('methods_status'))));
