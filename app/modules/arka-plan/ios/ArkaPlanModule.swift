import ExpoModulesCore
import UIKit
import UserNotifications

/// iOS arka planda yaklaşık 30 saniye verir; süre dolarsa görev kapatılır.
public final class ArkaPlanModule: Module {
  private var gorev: UIBackgroundTaskIdentifier = .invalid

  public func definition() -> ModuleDefinition {
    Name("ArkaPlan")

    Function("tut") { () -> Bool in
      DispatchQueue.main.async { [weak self] in
        guard let self, self.gorev == .invalid else { return }
        self.gorev = UIApplication.shared.beginBackgroundTask(withName: "yanit") { [weak self] in self?.kapat() }
      }
      return true
    }

    Function("birak") {
      DispatchQueue.main.async { [weak self] in self?.kapat() }
    }

    Function("bildir") { (baslik: String, metin: String) in
      let i = UNMutableNotificationContent()
      i.title = baslik
      i.body = metin
      i.sound = .default
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "yanit-hazir", content: i, trigger: nil))
    }

    Function("temizle") {
      UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["yanit-hazir"])
    }

    AsyncFunction("izinIste") { (promise: Promise) in
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { oldu, _ in
        promise.resolve(oldu)
      }
    }
  }

  private func kapat() {
    guard gorev != .invalid else { return }
    UIApplication.shared.endBackgroundTask(gorev)
    gorev = .invalid
  }
}
