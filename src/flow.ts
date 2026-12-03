import * as vscode from "vscode";

// --- Minimal multi-step input runner ---------------------------------------------------------

export class FlowBack {}
export class FlowCancel {}
export const BACK = new FlowBack();
export const CANCEL = new FlowCancel();

export type Step = () => Promise<Step | undefined>;

export interface PickOptions<T extends vscode.QuickPickItem> {
  title: string;
  placeholder?: string;
  items: T[];
  activeItem?: T;
  canGoBack: boolean;
  matchOnDescription?: boolean;
}

export interface MultiPickOptions<T extends vscode.QuickPickItem> extends PickOptions<T> {
  selectedItems?: T[];
}

export interface InputOptions {
  title: string;
  prompt: string;
  value?: string;
  placeholder?: string;
  canGoBack: boolean;
  validate: (value: string) => string | undefined;
  /** Optional live description shown as the prompt while typing valid input. */
  describe?: (value: string) => string | undefined;
}

export class Flow {
  private readonly stack: Step[] = [];

  async run(start: Step): Promise<void> {
    let step: Step | undefined = start;
    while (step) {
      if (this.stack[this.stack.length - 1] !== step) {
        this.stack.push(step);
      }
      try {
        step = await step();
      } catch (err) {
        if (err === BACK) {
          this.stack.pop();
          step = this.stack.pop();
        } else if (err === CANCEL) {
          step = undefined;
        } else {
          throw err;
        }
      }
    }
  }

  pick<T extends vscode.QuickPickItem>(options: PickOptions<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const qp = vscode.window.createQuickPick<T>();
      qp.title = options.title;
      qp.placeholder = options.placeholder;
      qp.items = options.items;
      qp.matchOnDescription = options.matchOnDescription ?? true;
      qp.ignoreFocusOut = true;
      if (options.activeItem) {
        qp.activeItems = [options.activeItem];
      }
      qp.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          qp.dispose();
        }
      };
      qp.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      qp.onDidAccept(() => {
        const item = qp.selectedItems[0] ?? qp.activeItems[0];
        if (item && item.kind !== vscode.QuickPickItemKind.Separator) {
          done(() => resolve(item));
        }
      });
      qp.onDidHide(() => done(() => reject(CANCEL)));
      qp.show();
    });
  }

  pickMany<T extends vscode.QuickPickItem>(options: MultiPickOptions<T>): Promise<T[]> {
    return new Promise<T[]>((resolve, reject) => {
      const qp = vscode.window.createQuickPick<T>();
      qp.title = options.title;
      qp.placeholder = options.placeholder;
      qp.items = options.items;
      qp.canSelectMany = true;
      qp.ignoreFocusOut = true;
      qp.selectedItems = options.selectedItems ?? [];
      qp.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          qp.dispose();
        }
      };
      qp.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      qp.onDidAccept(() => done(() => resolve([...qp.selectedItems])));
      qp.onDidHide(() => done(() => reject(CANCEL)));
      qp.show();
    });
  }

  input(options: InputOptions): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const ib = vscode.window.createInputBox();
      ib.title = options.title;
      ib.prompt = options.prompt;
      ib.value = options.value ?? "";
      ib.placeholder = options.placeholder;
      ib.ignoreFocusOut = true;
      ib.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          ib.dispose();
        }
      };
      const refresh = (value: string) => {
        const error = options.validate(value);
        ib.validationMessage = error;
        if (!error && options.describe) {
          ib.prompt = options.describe(value) ?? options.prompt;
        } else {
          ib.prompt = options.prompt;
        }
        return error;
      };
      refresh(ib.value);
      ib.onDidChangeValue(refresh);
      ib.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      ib.onDidAccept(() => {
        if (!refresh(ib.value)) {
          done(() => resolve(ib.value));
        }
      });
      ib.onDidHide(() => done(() => reject(CANCEL)));
      ib.show();
    });
  }
}

