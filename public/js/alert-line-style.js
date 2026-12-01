// Per-alert display preferences. These never participate in the alert's crossing condition.
// Old alerts without a `line` field retain the original visible orange dashed line.
export const ALERT_LINE_DEFAULT = Object.freeze({ visible: true, color: '#FF9800', style: 'dashed' });
export const ALERT_LINE_STYLES = Object.freeze(['solid', 'dashed', 'dotted']);

export function alertLineStyle(value) {
  return {
    visible: value?.visible !== false,
    color: typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)
      ? value.color.toUpperCase() : ALERT_LINE_DEFAULT.color,
    style: ALERT_LINE_STYLES.includes(value?.style) ? value.style : ALERT_LINE_DEFAULT.style,
  };
}
