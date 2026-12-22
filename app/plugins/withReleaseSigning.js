// Yayın (release) derlemesini yükleme anahtarıyla imzalar. Anahtar bilgileri depoda değil,
// derleme makinesindeki bir dosyada durur: MIHENK_SIGNING (ör. /guvenli/yer/signing.properties).
// Dosya yoksa Expo'nun varsayılanı (debug anahtarı) kullanılır.
const { withAppBuildGradle } = require('expo/config-plugins');

const SNIPPET = `
def mihenkSigning = new Properties()
def mihenkSigningFile = file(System.getenv("MIHENK_SIGNING") ?: "signing.properties")
if (mihenkSigningFile.exists()) { mihenkSigningFile.withInputStream { mihenkSigning.load(it) } }
`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes('mihenkSigning')) return cfg;
    g = g.replace(/^android \{/m, SNIPPET + '\nandroid {');
    g = g.replace(
      /signingConfigs \{\s*debug \{/,
      `signingConfigs {
        release {
            if (mihenkSigning['MIHENK_UPLOAD_STORE_FILE']) {
                storeFile file(mihenkSigning['MIHENK_UPLOAD_STORE_FILE'])
                storePassword mihenkSigning['MIHENK_UPLOAD_STORE_PASSWORD']
                keyAlias mihenkSigning['MIHENK_UPLOAD_KEY_ALIAS']
                keyPassword mihenkSigning['MIHENK_UPLOAD_KEY_PASSWORD']
            }
        }
        debug {`,
    );
    g = g.replace(
      /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig mihenkSigning['MIHENK_UPLOAD_STORE_FILE'] ? signingConfigs.release : signingConfigs.debug`,
    );
    cfg.modResults.contents = g;
    return cfg;
  });
};
