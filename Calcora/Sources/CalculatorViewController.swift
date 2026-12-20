import UIKit
import WebKit

final class CalculatorViewController: UIViewController, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let lightFeedback = UIImpactFeedbackGenerator(style: .light)
    private let mediumFeedback = UIImpactFeedbackGenerator(style: .medium)
    private var currentTheme = "slate"

    override var preferredStatusBarStyle: UIStatusBarStyle {
        currentTheme == "light" ? .darkContent : .lightContent
    }

    override var prefersHomeIndicatorAutoHidden: Bool {
        false
    }

    override func loadView() {
        let contentController = WKUserContentController()
        contentController.add(self, name: "haptics")
        contentController.add(self, name: "theme")

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: BundleSchemeHandler.scheme)
        config.websiteDataStore = .default()
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.11, green: 0.14, blue: 0.17, alpha: 1.0)
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.scrollView.bounces = false
        webView.scrollView.showsVerticalScrollIndicator = false
        webView.scrollView.showsHorizontalScrollIndicator = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false

        #if DEBUG
        if #available(iOS 16.4, *) {
            webView.isInspectable = true
        }
        #endif

        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        lightFeedback.prepare()
        mediumFeedback.prepare()
        applyThemeBackground("slate")
        webView.load(URLRequest(url: BundleSchemeHandler.baseURL))
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.name {
        case "haptics":
            guard let style = message.body as? String else { return }
            if style == "medium" || style == "heavy" {
                mediumFeedback.impactOccurred()
                mediumFeedback.prepare()
            } else {
                lightFeedback.impactOccurred()
                lightFeedback.prepare()
            }
        case "theme":
            guard let theme = message.body as? String else { return }
            applyThemeBackground(theme)
        default:
            break
        }
    }

    private func applyThemeBackground(_ theme: String) {
        currentTheme = theme
        let color: UIColor
        switch theme {
        case "dark":
            color = UIColor(red: 0.05, green: 0.055, blue: 0.067, alpha: 1.0)
        case "light":
            color = UIColor(red: 0.929, green: 0.945, blue: 0.961, alpha: 1.0)
        default:
            color = UIColor(red: 0.114, green: 0.141, blue: 0.173, alpha: 1.0)
        }
        view.backgroundColor = color
        webView.backgroundColor = color
        webView.scrollView.backgroundColor = color
        setNeedsStatusBarAppearanceUpdate()
    }
}
