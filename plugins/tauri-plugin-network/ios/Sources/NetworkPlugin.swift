import Foundation
import Network
import Tauri

class NetworkPlugin: Plugin {
    @objc public func isMetered(_ invoke: Invoke) {
        // currentPath は start するまで値を持たないので、最初の通知を待って返す
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { path in
            monitor.pathUpdateHandler = nil
            monitor.cancel()
            invoke.resolve(["metered": path.isExpensive])
        }
        monitor.start(queue: .global())
    }
}

@_cdecl("init_plugin_network")
func initPlugin() -> Plugin {
    return NetworkPlugin()
}
