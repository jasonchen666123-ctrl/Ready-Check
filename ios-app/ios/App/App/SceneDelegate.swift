import UIKit
import WebKit
import Capacitor

/// App 外壳的网页控制器：网页准备好后再调整滚动和手势（不要提前加载，否则 App 一打开就连不上）
class AppViewController: CAPBridgeViewController {
    private var loadingView: UIView?
    private var loadingStart = Date()
    static let taglines: [String: String] = [
        "zh": "魔兽无限组团助手", "zh-TW": "魔獸無限組團助手", "en": "WoW Forever raid helper",
        "ko": "WoW 포에버 공격대 도우미", "de": "Schlachtzugshelfer für WoW Forever",
        "fr": "Assistant de raid WoW Forever", "es": "Ayudante de bandas de WoW Forever",
    ]
    private var progressObserver: NSKeyValueObservation?
    private var loadingObserver: NSKeyValueObservation?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let web = webView else { return }
        showLoading(over: web)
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

    /// 启动加载画面：每次随机一张副本原画铺满，底部渐暗，上面是图标、名字、副标题和转圈；网页第一次加载完淡出
    private func showLoading(over web: WKWebView) {
        let bg = UIColor(red: 20/255, green: 26/255, blue: 36/255, alpha: 1)
        web.isOpaque = false
        web.backgroundColor = bg
        web.scrollView.backgroundColor = bg

        let cover = UIView(frame: view.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = bg
        cover.clipsToBounds = true

        // 副本原画（奥妮克希亚、海加尔、古墓、黑石塔上层），随机一张
        // 竖屏用竖版原画，横屏（iPad 横放）用横版原画，同一个副本
        let pick = Int.random(in: 1...4)
        let wide = view.bounds.width > view.bounds.height
        let art = UIImageView(image: UIImage(named: wide ? "LoadingArtWide\(pick)" : "LoadingArt\(pick)"))
        art.contentMode = .scaleAspectFill
        art.frame = cover.bounds
        art.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        art.alpha = 0
        cover.addSubview(art)

        // 从上到下渐暗，让底部的文字看得清
        let shade = GradientView(frame: cover.bounds)
        shade.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        shade.colors = [bg.withAlphaComponent(0.2), bg.withAlphaComponent(0.35), bg]
        shade.locations = [0, 0.45, 0.78]
        cover.addSubview(shade)

        let icon = UIImageView(image: UIImage(named: "LoadingIcon"))
        icon.layer.cornerRadius = 18
        icon.layer.cornerCurve = .continuous
        icon.clipsToBounds = true
        icon.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([icon.widthAnchor.constraint(equalToConstant: 76), icon.heightAnchor.constraint(equalToConstant: 76)])

        let title = UILabel()
        title.text = "Ready Check"
        title.font = .systemFont(ofSize: 26, weight: .heavy)
        title.textColor = .white
        let sub = UILabel()
        sub.font = .systemFont(ofSize: 15, weight: .regular)
        sub.textColor = UIColor(red: 0.71, green: 0.75, blue: 0.81, alpha: 1)
        // 副标题跟网站选的语言走（网站把语言记在 rc_lang cookie 里）；没选过就用中文
        sub.text = AppViewController.taglines["zh"]
        web.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
            let l = cookies.first { $0.name == "rc_lang" && $0.domain.contains("readycheckraids.com") }?.value ?? "zh"
            if let text = AppViewController.taglines[l] { DispatchQueue.main.async { sub.text = text } }
        }
        let spin = UIActivityIndicatorView(style: .medium)
        spin.color = UIColor(red: 1, green: 0.6, blue: 0.3, alpha: 1)
        spin.startAnimating()

        let stack = UIStackView(arrangedSubviews: [icon, title, sub, spin])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 6
        stack.setCustomSpacing(20, after: icon)
        stack.setCustomSpacing(30, after: sub)
        stack.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            stack.bottomAnchor.constraint(equalTo: cover.safeAreaLayoutGuide.bottomAnchor, constant: -64),
        ])

        // 原画淡入并缓慢拉近，像进本的过场
        art.transform = CGAffineTransform(scaleX: 1.08, y: 1.08)
        UIView.animate(withDuration: 0.5) { art.alpha = 1 }
        UIView.animate(withDuration: 6, delay: 0, options: [.curveEaseOut]) { art.transform = .identity }

        view.addSubview(cover)
        loadingView = cover
        loadingStart = Date()

        // 加载完成（进度到 100% 且不再加载）就收起；本地「连不上」页面也一样收起
        let check: (WKWebView) -> Void = { [weak self] w in
            if !w.isLoading && w.estimatedProgress >= 1 && w.url != nil { self?.hideLoading() }
        }
        progressObserver = web.observe(\.estimatedProgress, options: [.new]) { w, _ in check(w) }
        loadingObserver = web.observe(\.isLoading, options: [.new]) { w, _ in check(w) }
        // 保底：最多显示 20 秒，避免网络异常时一直挡住
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.hideLoading() }
    }

    private func hideLoading() {
        guard let cover = loadingView else { return }
        loadingView = nil
        progressObserver = nil
        loadingObserver = nil
        // 至少停留 1.2 秒，让人看清这次的副本原画
        let wait = max(0, 1.2 - Date().timeIntervalSince(loadingStart))
        DispatchQueue.main.async {
            UIView.animate(withDuration: 0.35, delay: wait, options: [.curveEaseOut], animations: { cover.alpha = 0 }) { _ in
                cover.removeFromSuperview()
            }
        }
    }
}

/// 竖向渐变（加载画面的遮罩）
final class GradientView: UIView {
    override class var layerClass: AnyClass { CAGradientLayer.self }
    var colors: [UIColor] = [] { didSet { (layer as! CAGradientLayer).colors = colors.map(\.cgColor) } }
    var locations: [NSNumber] = [] { didSet { (layer as! CAGradientLayer).locations = locations } }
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
