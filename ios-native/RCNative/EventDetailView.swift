import SwiftUI
import SafariServices

/// 活动详情：原生页面。左边缘右滑返回、导航栏返回键都是系统自带的
struct EventDetailView: View {
    @Environment(AppModel.self) private var model
    let event: RaidEvent
    @State private var showWeb = false
    @State private var tapped = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                hero
                VStack(alignment: .leading, spacing: 16) {
                    times
                    section("职责名额") {
                        HStack(spacing: 14) {
                            ForEach(Role.allCases, id: \.self) { r in RoleMeter(role: r, have: event.accepted(r), need: event.quota(r)) }
                        }
                        if let n = event.candidate_count, n > 0 {
                            Text("还有 \(n) 人在等待审核").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    section("活动说明") {
                        row("服务器", model.dict?.realm(event.realm_id)?.name)
                        row("阵营", event.faction == "horde" ? "部落" : event.faction == "alliance" ? "联盟" : nil)
                        row("团风格", model.dict?.style(event.style_id)?.name)
                        row("战利品", model.dict?.loot(event.loot_id)?.name)
                        row("集合地点", event.gather_location)
                        row("语音", event.voice_requirement)
                        row("最低等级", event.min_level.map { "\($0) 级" })
                        row("职业偏好", event.class_preferences)
                        row("进度", event.progress_note)
                    }
                    if let t = event.loot_note, !t.isEmpty { section("分配说明") { Text(t).font(.callout) } }
                    if let t = event.gear_requirements, !t.isEmpty { section("装备要求") { Text(t).font(.callout) } }
                    if let t = event.rules, !t.isEmpty { section("团规") { Text(t).font(.callout) } }
                }
                .padding(16)
            }
        }
        .background(Color.rcBg)
        .ignoresSafeArea(edges: .top)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareLink(item: event.webURL) { Image(systemName: "square.and.arrow.up") }
            }
        }
        .safeAreaInset(edge: .bottom) { signupBar }
        .sheet(isPresented: $showWeb) { SafariView(url: event.webURL).ignoresSafeArea() }
        .sensoryFeedback(.impact(weight: .medium), trigger: tapped)
    }

    private var hero: some View {
        ZStack(alignment: .bottomLeading) {
            // 图片用 overlay 放进固定大小的框里，宽度跟屏幕一样，不会把页面撑宽
            Color.clear
                .frame(maxWidth: .infinity)
                .frame(height: 300)
                .overlay(Art(url: event.detailArtURL))
                .clipped()
                .overlay(LinearGradient(colors: [.black.opacity(0.35), .clear, Color.rcBg], startPoint: .top, endPoint: .bottom))
            VStack(alignment: .leading, spacing: 4) {
                Text(model.dict?.instance(event.instance_id)?.name ?? event.instance_id)
                    .font(.subheadline.weight(.semibold)).foregroundStyle(Color.rcGold)
                Text(event.title).font(.largeTitle.bold()).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.7)
                HStack(spacing: 6) {
                    Text("\(event.max_size) 人")
                    Text("·")
                    Text("团长 \(event.commander_name ?? event.leader_name ?? "")")
                    if let rep = event.leader_rep, let avg = rep.avg, (rep.count ?? 0) > 0 {
                        Image(systemName: "star.fill").foregroundStyle(Color.rcGold)
                        Text(String(format: "%.1f", avg))
                    }
                }
                .font(.subheadline).foregroundStyle(.white.opacity(0.8))
            }
            .padding(16)
        }
    }

    private var times: some View {
        HStack(alignment: .top) {
            stat("开打", Fmt.time(event.start_at), Fmt.day(event.start_at))
            if let g = event.gather_at { stat("集合", Fmt.time(g), Fmt.day(g)) }
            if let d = event.signup_deadline { stat("报名截止", Fmt.time(d), Fmt.relative(d)) }
        }
        .padding(14)
        .background(Color.rcPanel, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func stat(_ label: String, _ big: String, _ small: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(big).font(.title2.weight(.semibold).monospacedDigit())
            Text(small).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func section<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.headline)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color.rcPanel, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    @ViewBuilder private func row(_ k: String, _ v: String?) -> some View {
        if let v, !v.isEmpty {
            HStack(alignment: .firstTextBaseline) {
                Text(k).foregroundStyle(.secondary).frame(width: 76, alignment: .leading)
                Text(v)
                Spacer(minLength: 0)
            }
            .font(.callout)
        }
    }

    private var signupBar: some View {
        HStack {
            VStack(alignment: .leading, spacing: 1) {
                Text("已录取 \(event.filled)/\(event.max_size)").font(.subheadline.weight(.semibold))
                Text(event.isOpen ? "报名截止 \(Fmt.relative(event.signup_deadline ?? event.start_at))" : "报名已截止")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button {
                tapped += 1
                showWeb = true
            } label: {
                Text(event.isOpen ? "报名" : "查看").font(.headline).frame(minWidth: 96).padding(.vertical, 4)
            }
            .buttonStyle(.borderedProminent)
            .tint(Color.rcLava)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.bar)
    }
}

/// 还没做成原生的页面，先在 App 里用系统浏览器面板打开网页版
struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let c = SFSafariViewController(url: url)
        c.preferredControlTintColor = UIColor(Color.rcGold)
        c.preferredBarTintColor = UIColor(Color.rcBg)
        return c
    }
    func updateUIViewController(_ c: SFSafariViewController, context: Context) {}
}
