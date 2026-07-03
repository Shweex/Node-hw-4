import bcrypt from 'bcrypt';
import createHttpError from 'http-errors';
import prisma from '../../prisma/client.js';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  REFRESH_COOKIE_OPTIONS,
} from '../utils/tokens.js';

const sanitizeUser = (user) => ({
  id: user.id,
  username: user.username,
  name: user.name,
});

const setRefreshTokenCookie = (res, refreshToken) => {
  res.cookie('refreshToken', refreshToken, REFRESH_COOKIE_OPTIONS);
};

const saveRefreshToken = async (userId, refreshToken) => {
  await prisma.refreshToken.deleteMany({ where: { userId } });
  await prisma.refreshToken.create({
    data: { token: refreshToken, userId },
  });
};

export const register = async (req, res) => {
  const { username, password, name } = req.body;

  const existingUser = await prisma.user.findUnique({ where: { username } });

  if (existingUser) {
    throw createHttpError(409, 'User with this username already exists');
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: { username, password: hashedPassword, name },
  });

  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  await saveRefreshToken(user.id, refreshToken);
  setRefreshTokenCookie(res, refreshToken);

  res.status(201).json({
    user: sanitizeUser(user),
    accessToken,
    refreshToken,
  });
};

export const login = async (req, res) => {
  const { username, password } = req.body;

  const user = await prisma.user.findUnique({ where: { username } });

  if (!user) {
    throw createHttpError(401, 'Invalid credentials');
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    throw createHttpError(401, 'Invalid credentials');
  }

  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  await saveRefreshToken(user.id, refreshToken);
  setRefreshTokenCookie(res, refreshToken);

  res.status(200).json({
    user: sanitizeUser(user),
    accessToken,
    refreshToken,
  });
};

export const refresh = async (req, res) => {
  const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;

  if (!refreshToken) {
    throw createHttpError(401, 'Invalid or expired token');
  }

  let payload;

  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw createHttpError(401, 'Invalid or expired token');
  }

  const storedToken = await prisma.refreshToken.findUnique({
    where: { token: refreshToken },
  });

  if (!storedToken) {
    throw createHttpError(401, 'Invalid or expired token');
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.id },
  });

  if (!user) {
    throw createHttpError(401, 'Invalid or expired token');
  }

  const newAccessToken = generateAccessToken(user);
  const newRefreshToken = generateRefreshToken(user);

  await prisma.refreshToken.delete({ where: { token: refreshToken } });
  await prisma.refreshToken.create({
    data: { token: newRefreshToken, userId: user.id },
  });

  setRefreshTokenCookie(res, newRefreshToken);

  res.status(200).json({
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  });
};

export const logout = async (req, res) => {
  await prisma.refreshToken.deleteMany({ where: { userId: req.user.id } });

  res.clearCookie('refreshToken', REFRESH_COOKIE_OPTIONS);
  res.status(200).json({ message: 'Logged out successfully' });
};

export const getMe = async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user.id },
    select: {
      id: true,
      username: true,
      name: true,
      createdAt: true,
    },
  });

  res.status(200).json(user);
};
