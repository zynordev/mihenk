// Android metin secim damla tutamaclari (textSelectHandle) ve varsayilan vurgu rengini
// Mihenk marka kirmizisi (#E30613) yapar; aksi halde Android turkuaz (#80CBC4) gosterir.
const { withAndroidStyles } = require('expo/config-plugins');

const ACCENT = '#E30613';

module.exports = function withSelectionAccent(config) {
  return withAndroidStyles(config, (cfg) => {
    const styles = cfg.modResults.resources?.style ?? [];
    const appTheme = styles.find((s) => s.$?.name === 'AppTheme');
    if (!appTheme) return cfg;
    appTheme.item = appTheme.item ?? [];
    for (const name of ['colorAccent', 'colorControlActivated']) {
      const existing = appTheme.item.find((i) => i.$?.name === name);
      if (existing) existing._ = ACCENT;
      else appTheme.item.push({ $: { name }, _: ACCENT });
    }
    return cfg;
  });
};
