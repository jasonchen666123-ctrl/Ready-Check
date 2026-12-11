import UIKit
import WebKit
import Capacitor

/// App 外壳的网页控制器：网页准备好后再调整滚动和手势（不要提前加载，否则 App 一打开就连不上）
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let web = webView else { return }
        let sv = web.scrollView
        // 关掉整页回弹：不然往下拉/往上推到头时，固定的导航栏会跟着页面一起被拖动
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
}

// Xcode 27（iOS 27 SDK）要求用场景生命周期：窗口在这里创建，不然 App 一打开就闪退
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    static let home = URL(string: "https://readycheckraids.com/raids")!

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    /// 回到前台时：如果停在「连不上」页面（不是网站），自动重新打开网站
    func sceneDidBecomeActive(_ scene: UIScene) {
        guard let web = (window?.rootViewController as? CAPBridgeViewController)?.webView else { return }
        if web.url?.scheme != "https" && !web.isLoading {
            web.load(URLRequest(url: SceneDelegate.home))
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
