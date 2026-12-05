export type ErrorCode =
  | 'chooseImage' | 'choosePng' | 'environment' | 'fileLarge' | 'dimensions' | 'unsupported' | 'pngOnly'
  | 'corruptImage' | 'alreadyEncoded' | 'animated' | 'canvas' | 'smallImage' | 'overCapacity'
  | 'emptyMessage' | 'passwordShort' | 'passwordLong' | 'passwordMismatch'
  | 'passwordRequired' | 'noMessage' | 'version' | 'invalidData' | 'authentication'
  | 'pngExport' | 'shareFailed' | 'copyFailed' | 'unexpected';

export class StegaError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.name = 'StegaError';
    this.code = code;
  }
}
