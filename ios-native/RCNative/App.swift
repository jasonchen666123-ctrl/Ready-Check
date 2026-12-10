import SwiftUI

@main
struct RCNativeApp: App {
    @State private var model = AppModel()
    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(.dark)
                .tint(Color.rcGold)
                .task {
                    await model.loadDictionary()
                    await model.loadLobby()
                }
        }
    }
}

/// 系统原生的标签栏：手机在底部；折叠屏展开、iPad 上自动变成顶部标签或侧边栏
struct RootView: View {
    @Environment(AppModel.self) private var model
    @State private var tab = "lobby"

    var body: some View {
        @Bindable var model = model
        TabView(selection: $tab) {
            Tab("找团", systemImage: "magnifyingglass", value: "lobby") { LobbyView() }
            Tab("我的活动", systemImage: "calendar", value: "mine") {
                Placeholder(title: "我的活动", symbol: "calendar", text: "报名过的团、自己建的团会显示在这里。")
            }
            Tab("聊天", systemImage: "bubble.left.and.bubble.right", value: "chat") {
                Placeholder(title: "聊天", symbol: "bubble.left.and.bubble.right", text: "团队聊天和私信。")
            }
            Tab("消息", systemImage: "bell", value: "inbox") {
                Placeholder(title: "消息", symbol: "bell", text: "录取、替补、开团提醒。")
            }
            .badge(3)
            Tab("我的", systemImage: "person.crop.circle", value: "me") { MeView() }
        }
        .tabViewStyle(.sidebarAdaptable)
        .sensoryFeedback(.selection, trigger: tab)
        .sheet(isPresented: $model.needsRegion) {
            RegionPicker().presentationDetents([.medium]).interactiveDismissDisabled()
        }
    }
}

struct Placeholder: View {
    let title: String
    let symbol: String
    let text: String
    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label(title, systemImage: symbol)
            } description: {
                Text(text + "\n演示版只做了「找团」，这一页之后再做成原生。")
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.rcBg)
            .navigationTitle(title)
        }
    }
}

struct RegionPicker: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        NavigationStack {
            List(model.dict?.regions ?? []) { r in
                Button { Task { await model.chooseRegion(r.id) } } label: {
                    HStack {
                        Text(r.name)
                        Spacer()
                        if model.regionId == r.id { Image(systemName: "checkmark").foregroundStyle(Color.rcGold) }
                    }
                }
                .foregroundStyle(.primary)
            }
            .navigationTitle("选择你玩的大区")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

struct MeView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 12) {
                        Image(systemName: "person.crop.circle.fill").font(.system(size: 44)).foregroundStyle(.secondary)
                        VStack(alignment: .leading) {
                            Text("未登录").font(.headline)
                            Text("演示版还没接登录").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                Section("设置") {
                    NavigationLink { RegionPicker() } label: {
                        LabeledContent("大区", value: model.dict?.regions.first { $0.id == model.regionId }?.name ?? "未选择")
                    }
                    Link(destination: API.base) { Label("打开网页版", systemImage: "safari") }
                }
                Section {
                    LabeledContent("版本", value: "原生演示版 0.1")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.rcBg)
            .navigationTitle("我的")
        }
    }
}
