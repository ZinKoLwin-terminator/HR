import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { LoginComponent, REMEMBERED_LOGIN_KEY } from './login.component';

describe('LoginComponent "Remember me"', () => {
  const signIn = vi.fn(() => of({}));

  function create() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideRouter([]), { provide: AuthService, useValue: { signIn } }],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    return fixture;
  }

  function signInWith(remember: boolean) {
    const fixture = create();
    fixture.componentInstance['form'].setValue({
      email: ' EMP-001 ',
      password: 'a-long-password-1',
      remember,
    });
    fixture.componentInstance['submit']();
  }

  beforeEach(() => localStorage.clear());

  it('fills in the sign-in name next time, and never stores the password', () => {
    signInWith(true);

    expect(localStorage.getItem(REMEMBERED_LOGIN_KEY)).toBe('EMP-001');
    expect(JSON.stringify(localStorage)).not.toContain('a-long-password-1');
    expect(create().componentInstance['form'].getRawValue()).toEqual({
      email: 'EMP-001',
      password: '',
      remember: true,
    });
  });

  it('forgets the sign-in name when signing in unchecked', () => {
    localStorage.setItem(REMEMBERED_LOGIN_KEY, 'EMP-001');

    signInWith(false);

    expect(localStorage.getItem(REMEMBERED_LOGIN_KEY)).toBeNull();
  });
});
