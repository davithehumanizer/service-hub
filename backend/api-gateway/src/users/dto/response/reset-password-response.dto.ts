import { ApiProperty } from '@nestjs/swagger';

export class ResetPasswordResponseDto {
  static name = 'User.ResetPassword.Response';
  @ApiProperty({
    description: 'Success message',
    example: 'Password reset successfully',
  })
  message: string;

  @ApiProperty({
    description: 'Always true: the answer does not tell whether an email leaves.',
    example: true,
  })
  emailSent: boolean;
}
