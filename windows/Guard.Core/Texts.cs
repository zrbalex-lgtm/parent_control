namespace ParentControl.Core;

/// <summary>User-facing strings shown on the child's PC (neutral wording, no family roles).</summary>
public static class Texts
{
    public const string Title = "Экранное время";

    public static string Lock(LockReason reason, string? windowFrom, string? windowTo) => reason switch
    {
        LockReason.Limit => "Время за компьютером на сегодня закончилось.",
        LockReason.Window => $"Сейчас компьютер недоступен.\nРазрешённое время: {windowFrom}–{windowTo}.",
        LockReason.NotUnlocked => "Доступ на сегодня ещё не открыт.",
        LockReason.Tamper => "Обнаружено вмешательство в работу программы.\nКомпьютер заблокирован до проверки.",
        LockReason.NotConfigured => "Программа экранного времени не настроена.\nКомпьютер недоступен до настройки.",
        _ => "Компьютер заблокирован.",
    };

    /// <summary>Added to the lock text when the session is about to be signed out.</summary>
    public static string SignOut(DateTimeOffset untilLocal) =>
        $"Вход в Windows закрыт до {untilLocal:HH:mm}.\nСеанс будет завершён, несохранённое пропадёт.";

    /// <summary>A block set "until switched off" ends in year 2100 or later: no time to show.</summary>
    public static string AppBlocked(string group, DateTimeOffset untilLocal) =>
        untilLocal.Year >= 2099 ? $"«{group}» заблокировано." : $"«{group}» заблокировано до {untilLocal:HH:mm}.";

    /// <summary>Short status line for the tray window.</summary>
    public static string LockShort(string? reason) => reason switch
    {
        nameof(LockReason.NotUnlocked) => "Доступ закрыт",
        nameof(LockReason.Tamper) or nameof(LockReason.NotConfigured) => "Заблокировано",
        _ => "Время вышло",
    };

    public const string LockFooter = "Сейчас будет выход на экран входа. Программы останутся открытыми.";

    public static string Warn(int minutesLeft) => minutesLeft <= 1
        ? "Осталась 1 минута! Сохрани игру — скоро выход на экран входа."
        : $"Осталось {minutesLeft} мин. Сохрани игру заранее.";

    public static string RequestResult(RequestInfo r) => (r.Kind, r.Status) switch
    {
        (RequestKinds.Unlock, RequestStatuses.Approved) => "Доступ на сегодня открыт.",
        (RequestKinds.Unlock, _) => "Запрос на открытие доступа отклонён.",
        (_, RequestStatuses.Approved) => $"Добавлено {r.GrantedMinutes ?? r.Minutes} мин.",
        _ => $"Запрос на {r.Minutes} мин отклонён.",
    };

    public static string OpenRequest(int minutes, string kind) => kind == RequestKinds.Unlock
        ? "Запрос на открытие доступа отправлен — ждём ответа."
        : $"Запрос на {minutes} мин отправлен — ждём ответа.";

    public const string RequestSent = "Запрос отправлен — ждём ответа.";
    public const string RequestAlreadyPending = "Запрос уже отправлен — ждём ответа.";

    /// <summary>Explains which rule the countdown follows.</summary>
    public static string RemainingBy(string? by, string? windowTo) => by switch
    {
        RemainingReasons.Window => $"до конца разрешённого времени ({windowTo})",
        RemainingReasons.Limit => "по дневному лимиту",
        RemainingReasons.Lock => "до блокировки",
        RemainingReasons.Grant => "по одобренному запросу",
        _ => "",
    };

    public static string Remaining(int? minutes) => minutes is { } m
        ? $"{m / 60}:{m % 60:00}"
        : "без ограничений";
}
