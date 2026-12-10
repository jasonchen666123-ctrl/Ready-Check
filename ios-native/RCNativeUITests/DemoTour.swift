import XCTest

/// 在模拟器里把演示版走一遍：每一步截图（存到 SHOTS_DIR），配合录屏给人看效果
final class DemoTour: XCTestCase {
    var n = 0
    func shot(_ app: XCUIApplication, _ name: String) {
        n += 1
        let dir = ProcessInfo.processInfo.environment["SHOTS_DIR"] ?? NSTemporaryDirectory()
        let url = URL(fileURLWithPath: dir).appendingPathComponent(String(format: "%02d-%@.png", n, name))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: url)
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    func testTour() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-sample"]
        app.launch()
        let card = app.buttons["event-card"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        sleep(4) // 等封面图下载
        shot(app, "lobby")

        app.swipeUp(); sleep(1); app.swipeDown(); sleep(1)
        card.tap()
        sleep(4)
        shot(app, "detail")
        app.swipeUp(); sleep(1)
        shot(app, "detail-scrolled")

        // 从屏幕左边缘往右滑：返回
        let w = app.windows.firstMatch
        let start = w.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        let end = w.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: end)
        sleep(2)
        shot(app, "swiped-back")

        app.buttons["我的"].firstMatch.tap(); sleep(2)
        shot(app, "me")
        app.buttons["消息"].firstMatch.tap(); sleep(2)
        shot(app, "inbox")
        app.buttons["找团"].firstMatch.tap(); sleep(1)

        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(3)
        shot(app, "landscape")
        XCUIDevice.shared.orientation = .portrait
        sleep(1)
    }
}
