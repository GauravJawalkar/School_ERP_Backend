export interface ValidationFieldError {
    field: string;
    message: string;
}

export class ApiError extends Error {
    public readonly status: number;
    public readonly errors?: ValidationFieldError[];

    constructor(
        status: number,
        message: string,
        errors?: ValidationFieldError[]
    ) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.errors = errors;
        Object.setPrototypeOf(this, ApiError.prototype);
    }
}
