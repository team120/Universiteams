import { HttpException, HttpStatus } from '@nestjs/common';

export const POSTGRES_FK_CONSTRAINT_ERROR = '23503';
export const POSTGRES_UNIQUE_VIOLATION_ERROR = '23505';

export class DbException extends HttpException {
  constructor(messageToLog?: string, stack?: string) {
    super(
      'Ocurrió un error inesperado en el servidor',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
    this.message = messageToLog;
    this.stack = stack;
  }
}

export class NotFound extends HttpException {
  constructor(validationMessage: string, messageToLog?: string) {
    super(validationMessage, HttpStatus.NOT_FOUND);
    this.message = messageToLog ?? validationMessage;
  }
}

export class Unauthorized extends HttpException {
  constructor(messageToLog?: string) {
    super('No autorizado', HttpStatus.UNAUTHORIZED);
    this.message = messageToLog;
  }
}

// For an authenticated user who lacks the role an action needs
export class Forbidden extends HttpException {
  constructor(messageToLog?: string) {
    super('Acceso denegado', HttpStatus.FORBIDDEN);
    this.message = messageToLog;
  }
}

export class BadRequest extends HttpException {
  constructor(validationMessage: string, messageToLog?: string) {
    super(validationMessage, HttpStatus.BAD_REQUEST);
    this.message = messageToLog ?? validationMessage;
  }
}
export class FKConstraintException extends HttpException {
  constructor(messageToLog: string) {
    super(messageToLog, HttpStatus.BAD_REQUEST);
    this.message = messageToLog;
  }
}
