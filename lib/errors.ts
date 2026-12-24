/** خطأ يحمل رمز HTTP ليحوّله handleError إلى استجابة مناسبة */
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
