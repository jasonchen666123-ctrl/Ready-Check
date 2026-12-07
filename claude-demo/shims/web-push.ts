/** 演示版不发系统推送 */
const wp = { setVapidDetails() {}, async sendNotification() { throw Object.assign(new Error("演示版不发送系统推送"), { statusCode: 0 }); }, generateVAPIDKeys() { return { publicKey: "", privateKey: "" }; } };
export default wp;
export const { setVapidDetails, sendNotification } = wp;
