// (adicionado) Windows: modo jogo. Com um jogo (ou vídeo) em tela cheia na frente, o Jarvis fica só na voz: continua
// ouvindo e falando, mas não desenha nada por cima (host.js: __jarvisGaming), deixa todo clique passar para o jogo e
// solta o Esc (voice.rs: refresh_esc), que senão ficaria preso no Jarvis e não chegaria ao menu do jogo.
// Só usa o que o próprio Windows diz da janela da frente (tamanho e estado de tela cheia): nada lê o jogo.
use std::sync::atomic::{AtomicBool, Ordering};
use std::{thread, time::Duration};

use tauri::{AppHandle, Manager};

pub(crate) static GAME: AtomicBool = AtomicBool::new(false);

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct R {
    l: i32,
    t: i32,
    r: i32,
    b: i32,
}

#[repr(C)]
struct MonitorInfo {
    size: u32,
    monitor: R,
    work: R,
    flags: u32,
}

#[link(name = "user32")]
extern "system" {
    fn GetForegroundWindow() -> isize;
    fn GetWindowRect(h: isize, r: *mut R) -> i32;
    fn MonitorFromWindow(h: isize, flags: u32) -> isize;
    fn GetMonitorInfoW(m: isize, info: *mut MonitorInfo) -> i32;
    fn GetShellWindow() -> isize;
    fn GetDesktopWindow() -> isize;
    fn GetWindowThreadProcessId(h: isize, pid: *mut u32) -> u32;
    fn GetClassNameW(h: isize, buf: *mut u16, n: i32) -> i32;
    fn GetWindowLongW(h: isize, index: i32) -> i32;
}
#[link(name = "shell32")]
extern "system" {
    fn SHQueryUserNotificationState(state: *mut i32) -> i32;
}

// QUERY_USER_NOTIFICATION_STATE: 2 = um app em tela cheia (ou apresentação), 3 = jogo Direct3D em tela cheia exclusiva.
const QUNS_BUSY: i32 = 2;
const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;

/// A decisão, separada para teste: tela cheia exclusiva, ou uma janela de outro app (não a área de trabalho) cobrindo
/// a tela inteira dela sem barra de título (jogos em "tela cheia sem bordas", como o Valorant costuma rodar). Uma janela
/// maximizada com barra de título não conta, mesmo com a barra de tarefas escondida.
pub(crate) fn is_game(quns: i32, front: Option<R>, monitor: Option<R>, desktop: bool, own: bool, captioned: bool) -> bool {
    if own || desktop {
        return false;
    }
    if quns == QUNS_RUNNING_D3D_FULL_SCREEN {
        return true;
    }
    match (front, monitor) {
        (Some(f), Some(m)) => {
            let covers = f.l <= m.l && f.t <= m.t && f.r >= m.r && f.b >= m.b && m.r > m.l && m.b > m.t;
            !captioned && (covers || (quns == QUNS_BUSY && f == m))
        }
        _ => false,
    }
}

fn class_of(h: isize) -> String {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

fn game_in_front() -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg == 0 {
            return false;
        }
        let mut quns = 0i32;
        if SHQueryUserNotificationState(&mut quns) != 0 {
            quns = 0;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(fg, &mut pid);
        let own = pid == std::process::id();
        let class = class_of(fg);
        // A área de trabalho e a barra de tarefas também cobrem a tela, mas não são jogo.
        let desktop = fg == GetShellWindow() || fg == GetDesktopWindow() || matches!(class.as_str(), "WorkerW" | "Progman" | "Shell_TrayWnd");
        let mut f = R::default();
        let front = (GetWindowRect(fg, &mut f) != 0).then_some(f);
        let mon = MonitorFromWindow(fg, 2); // MONITOR_DEFAULTTONEAREST
        let mut info = MonitorInfo { size: std::mem::size_of::<MonitorInfo>() as u32, monitor: R::default(), work: R::default(), flags: 0 };
        let monitor = (mon != 0 && GetMonitorInfoW(mon, &mut info) != 0).then_some(info.monitor);
        let _ = (info.work, info.flags);
        const WS_CAPTION: u32 = 0x00C0_0000;
        let captioned = (GetWindowLongW(fg, -16) as u32 & WS_CAPTION) == WS_CAPTION; // GWL_STYLE
        is_game(quns, front, monitor, desktop, own, captioned)
    }
}

pub(crate) fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut n: u32 = 0;
        let mut streak: u32 = 0;
        loop {
            thread::sleep(Duration::from_millis(500));
            if crate::sidecar::QUITTING.load(Ordering::SeqCst) {
                return;
            }
            n = n.wrapping_add(1);
            // Liga depois de 1 s seguido em tela cheia (um alt-tab rápido não pisca o Jarvis); desliga na hora.
            streak = if game_in_front() { streak.saturating_add(1) } else { 0 };
            let on = streak >= 2;
            let was = GAME.swap(on, Ordering::Relaxed);
            if on != was {
                eprintln!("[fullscreen] game {}", if on { "in front" } else { "gone" });
                let a2 = app.clone();
                let _ = app.run_on_main_thread(move || crate::voice::refresh_esc(&a2));
            }
            // Repetido a cada 2 s enquanto dura: uma sobreposição recriada nesse meio começa sem saber.
            if on != was || (on && n.is_multiple_of(4)) {
                if on {
                    crate::OVERLAY_HOT.store(false, Ordering::Relaxed);
                }
                for (label, w) in app.webview_windows() {
                    if crate::is_overlay(&label) {
                        if on {
                            let _ = w.set_ignore_cursor_events(true);
                        }
                        let _ = w.eval(format!("window.__jarvisGaming&&__jarvisGaming({on})"));
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const MON: R = R { l: 0, t: 0, r: 2560, b: 1440 };

    #[test]
    fn a_game_filling_the_screen_is_a_game() {
        assert!(is_game(3, None, None, false, false, false), "tela cheia exclusiva");
        assert!(is_game(0, Some(MON), Some(MON), false, false, false), "sem bordas, do tamanho da tela");
        assert!(is_game(0, Some(R { l: -8, t: -8, r: 2568, b: 1448 }), Some(MON), false, false, false), "um pouco maior que a tela");
        assert!(is_game(2, Some(R { l: 2560, t: 0, r: 5120, b: 1440 }), Some(R { l: 2560, t: 0, r: 5120, b: 1440 }), false, false, false), "no segundo monitor");
    }

    #[test]
    fn everything_else_is_not() {
        assert!(!is_game(0, Some(R { l: 0, t: 0, r: 2560, b: 1392 }), Some(MON), false, false, false), "janela maximizada (a barra de tarefas aparece)");
        assert!(!is_game(0, Some(R { l: 100, t: 100, r: 900, b: 700 }), Some(MON), false, false, false), "janela comum");
        assert!(!is_game(0, Some(MON), Some(MON), true, false, false), "a área de trabalho");
        assert!(!is_game(3, Some(MON), Some(MON), false, true, false), "o próprio Jarvis");
        assert!(!is_game(0, None, Some(MON), false, false, false));
        assert!(!is_game(0, Some(R { l: -8, t: -8, r: 2568, b: 1448 }), Some(MON), false, false, true), "maximizada com barra de título");
        assert!(!is_game(0, Some(MON), Some(R::default()), false, false, false), "monitor sem tamanho");
    }
}
