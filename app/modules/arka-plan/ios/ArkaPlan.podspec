Pod::Spec.new do |s|
  s.name           = 'ArkaPlan'
  s.version        = '1.0.0'
  s.summary        = 'Yanıt sürerken uygulamayı kısa süre açık tutar ve bitince yerel bildirim gösterir'
  s.author         = 'HK Yazılım'
  s.homepage       = 'https://hkyazilim.com.tr'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
