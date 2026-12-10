import UIKit
import Capacitor

// Xcode 27（iOS 27 SDK）要求用场景生命周期：窗口在这里创建，不然 App 一打开就闪退
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let bridge = CAPBridgeViewController()
        window?.rootViewController = bridge
        window?.makeKeyAndVisible()
        bridge.loadViewIfNeeded()
        // 关掉整页回弹：不然往下拉/往上推到头时，固定的导航栏会跟着页面一起被拖动
        if let web = bridge.webView {
            let sv = web.scrollView
            sv.bounces = false
            sv.alwaysBounceVertical = false
            sv.alwaysBounceHorizontal = false
            sv.showsHorizontalScrollIndicator = false
            // 像原生 App：不能双指缩放，点输入框也不放大
            sv.minimumZoomScale = 1
            sv.maximumZoomScale = 1
            sv.pinchGestureRecognizer?.isEnabled = false
            // 从屏幕左边缘向右滑：返回上一页
            web.allowsBackForwardNavigationGestures = true
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
